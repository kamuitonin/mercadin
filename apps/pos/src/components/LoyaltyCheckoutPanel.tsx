import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  calculateLineTotalCents,
  formatQtyMilli,
  generateUuidV7,
  inferDefaultPhoneCountryCode,
  normalizePhone,
  type Customer,
  type MercadinService,
  type Product,
} from '@mercadin/core';
import {
  Award,
  CheckCircle2,
  Gift,
  MessageCircle,
  Sparkles,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { PhoneCountryInput } from './PhoneCountryInput';
import { composePhoneWithCountryCode } from '../lib/phoneCountries';
import { useStoreSettings } from '../lib/settings';

export interface LoyaltyRewardSelection {
  id: string;
  product: Product;
  qtyMilli: number;
  mode: 'add_free' | 'zero_cart';
}

export interface LoyaltyCheckoutPanelProps {
  service: MercadinService;
  products: Product[];
  cartItems: Array<{ product: Product; qtyMilli: number }>;
  /** Paid total of non-reward items (already reflects any applied zero_cart rewards). */
  paidTotalCents: number;
  selectedCustomer: Customer | null;
  onSelectCustomer: (customer: Customer | null) => void;
  rewardSelections: LoyaltyRewardSelection[];
  onChangeRewardSelections: (next: LoyaltyRewardSelection[]) => void;
}

export function LoyaltyCheckoutPanel({
  service,
  products,
  cartItems,
  paidTotalCents,
  selectedCustomer,
  onSelectCustomer,
  rewardSelections,
  onChangeRewardSelections,
}: LoyaltyCheckoutPanelProps) {
  const { settings, formatMoney, t, language } = useStoreSettings();
  const loyaltyConfig = settings.loyaltyConfig;
  const threshold = loyaltyConfig.spendThresholdCents;
  const defaultCountryCode = inferDefaultPhoneCountryCode(
    settings.currencyCode,
    loyaltyConfig.defaultPhoneCountryCode,
  );

  const [searchCountryCode, setSearchCountryCode] = useState(defaultCountryCode);
  const [phoneQuery, setPhoneQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [lookupNotFound, setLookupNotFound] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);

  // Quick registration form state
  const [regCountryCode, setRegCountryCode] = useState(defaultCountryCode);
  const [regPhone, setRegPhone] = useState('');
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regBirthday, setRegBirthday] = useState('');
  const [regOptIn, setRegOptIn] = useState(false);
  const [regSaving, setRegSaving] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);

  useEffect(() => {
    setSearchCountryCode(defaultCountryCode);
    setRegCountryCode(defaultCountryCode);
  }, [defaultCountryCode]);

  const lookupSeqRef = useRef(0);
  const lastAutoSearchedRef = useRef('');

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const cartQtyByProductId = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of cartItems) {
      map.set(item.product.id, (map.get(item.product.id) ?? 0) + item.qtyMilli);
    }
    return map;
  }, [cartItems]);

  const zeroedQtyByProductId = useMemo(() => {
    const map = new Map<string, number>();
    for (const sel of rewardSelections) {
      if (sel.mode === 'zero_cart') {
        map.set(sel.product.id, (map.get(sel.product.id) ?? 0) + sel.qtyMilli);
      }
    }
    return map;
  }, [rewardSelections]);

  const runLookup = useCallback(
    async (countryCode: string, rawLocalPhone: string, isManual: boolean) => {
      const localDigits = normalizePhone(rawLocalPhone);
      if (localDigits.length < 6) {
        if (isManual) {
          setLookupError(t('loyalty.checkout.errorPhoneShort'));
          setLookupNotFound(false);
        }
        return;
      }

      const composed = composePhoneWithCountryCode(countryCode, rawLocalPhone);
      const seq = ++lookupSeqRef.current;
      setSearching(true);
      setLookupError(null);
      setLookupNotFound(false);

      try {
        const found = await service.getCustomerByPhone(composed);
        if (seq !== lookupSeqRef.current) return;
        if (found) {
          onSelectCustomer(found);
          setLookupNotFound(false);
          setPhoneQuery('');
          lastAutoSearchedRef.current = '';
        } else {
          setLookupNotFound(true);
          setRegCountryCode(countryCode);
          setRegPhone(rawLocalPhone.trim());
          setRegError(null);
        }
      } catch (err) {
        if (seq !== lookupSeqRef.current) return;
        setLookupError(err instanceof Error ? err.message : 'Error');
      } finally {
        if (seq === lookupSeqRef.current) {
          setSearching(false);
        }
      }
    },
    [onSelectCustomer, service, t],
  );

  // Debounced auto-lookup when local digits >= 8 or full composed digits >= 10
  useEffect(() => {
    if (selectedCustomer) return;
    const localDigits = normalizePhone(phoneQuery);
    const composedDigits = normalizePhone(
      composePhoneWithCountryCode(searchCountryCode, phoneQuery),
    );
    if (localDigits.length < 8 && composedDigits.length < 10) {
      setLookupNotFound(false);
      lastAutoSearchedRef.current = '';
      return;
    }
    const cacheKey = `${searchCountryCode}:${composedDigits}`;
    if (cacheKey === lastAutoSearchedRef.current) return;

    const timer = window.setTimeout(() => {
      lastAutoSearchedRef.current = cacheKey;
      void runLookup(searchCountryCode, phoneQuery, false);
    }, 350);

    return () => window.clearTimeout(timer);
  }, [phoneQuery, runLookup, searchCountryCode, selectedCustomer]);

  const handleClearCustomer = () => {
    lookupSeqRef.current += 1;
    onSelectCustomer(null);
    onChangeRewardSelections([]);
    setPhoneQuery('');
    setSearchCountryCode(defaultCountryCode);
    setRegCountryCode(defaultCountryCode);
    setLookupNotFound(false);
    setLookupError(null);
    setRegError(null);
    lastAutoSearchedRef.current = '';
  };

  const handleQuickRegister = async () => {
    const trimmedLocal = regPhone.trim();
    if (normalizePhone(trimmedLocal).length < 6) {
      setRegError(t('loyalty.checkout.errorPhoneShort'));
      return;
    }
    const fullPhone = composePhoneWithCountryCode(regCountryCode, trimmedLocal);

    setRegSaving(true);
    setRegError(null);
    try {
      const created = await service.createCustomer({
        phone: fullPhone,
        name: regName.trim() || null,
        email: regEmail.trim() || null,
        birthday: regBirthday.trim() || null,
        whatsappOptIn: regOptIn,
      });
      onSelectCustomer(created);
      setLookupNotFound(false);
      setPhoneQuery('');
      setRegPhone('');
      setRegCountryCode(defaultCountryCode);
      setRegName('');
      setRegEmail('');
      setRegBirthday('');
      setRegOptIn(false);
      lastAutoSearchedRef.current = '';
    } catch (err) {
      setRegError(err instanceof Error ? err.message : 'Error');
    } finally {
      setRegSaving(false);
    }
  };

  // Loyalty preview math based on current effective paidTotalCents
  const preview = useMemo(() => {
    if (!selectedCustomer) return null;
    const currentProgress = selectedCustomer.loyaltyProgressCents;
    const currentRewards = selectedCustomer.loyaltyRewardsAvailable;
    const totalAfterPaid = currentProgress + Math.max(0, paidTotalCents);
    const unlockedNow =
      loyaltyConfig.enabled && threshold > 0 ? Math.floor(totalAfterPaid / threshold) : 0;
    const remainingAfter =
      loyaltyConfig.enabled && threshold > 0 ? totalAfterPaid % threshold : currentProgress;
    const availableAfterEarn = currentRewards + unlockedNow;
    const remainingRedeemable = availableAfterEarn - rewardSelections.length;
    const progressPct =
      threshold > 0
        ? Math.min(100, Math.round((remainingAfter / threshold) * 100))
        : 0;
    return {
      currentProgress,
      currentRewards,
      unlockedNow,
      remainingAfter,
      availableAfterEarn,
      remainingRedeemable,
      progressPct,
    };
  }, [loyaltyConfig.enabled, paidTotalCents, rewardSelections.length, selectedCustomer, threshold]);

  const resolvedRewardProducts = useMemo(() => {
    return loyaltyConfig.rewardProducts
      .map((cfg) => {
        const product = productMap.get(cfg.productId);
        if (!product) return null;
        return { product, qtyMilli: cfg.qtyMilli };
      })
      .filter((entry): entry is { product: Product; qtyMilli: number } => entry !== null);
  }, [loyaltyConfig.rewardProducts, productMap]);

  const canZeroCartItem = useCallback(
    (product: Product, qtyMilli: number): boolean => {
      if (!selectedCustomer || !preview) return false;
      const inCartQty = cartQtyByProductId.get(product.id) ?? 0;
      const alreadyZeroed = zeroedQtyByProductId.get(product.id) ?? 0;
      if (inCartQty - alreadyZeroed < qtyMilli) return false;

      // Anti-loop rule: zeroing this line MUST NOT drop availableAfterEarn below total redeemed rewards
      const lineDiscountCents = calculateLineTotalCents(qtyMilli, product.priceCents);
      const hypotheticalPaid = Math.max(0, paidTotalCents - lineDiscountCents);
      const hypotheticalUnlocked =
        loyaltyConfig.enabled && threshold > 0
          ? Math.floor((selectedCustomer.loyaltyProgressCents + hypotheticalPaid) / threshold)
          : 0;
      const hypotheticalAvailable =
        selectedCustomer.loyaltyRewardsAvailable + hypotheticalUnlocked;

      return hypotheticalAvailable >= rewardSelections.length + 1;
    },
    [
      cartQtyByProductId,
      loyaltyConfig.enabled,
      paidTotalCents,
      preview,
      rewardSelections.length,
      selectedCustomer,
      threshold,
      zeroedQtyByProductId,
    ],
  );

  const handleAddReward = (product: Product, qtyMilli: number, mode: 'add_free' | 'zero_cart') => {
    if (!preview || preview.remainingRedeemable <= 0) return;
    if (mode === 'zero_cart' && !canZeroCartItem(product, qtyMilli)) return;
    onChangeRewardSelections([
      ...rewardSelections,
      {
        id: generateUuidV7(),
        product,
        qtyMilli,
        mode,
      },
    ]);
  };

  const handleRemoveReward = (id: string) => {
    onChangeRewardSelections(rewardSelections.filter((sel) => sel.id !== id));
  };

  return (
    <div
      className="rounded-lg border border-[#E5E3DC] bg-white p-3.5 space-y-3"
      data-testid="loyalty-checkout-panel"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Award className="h-4 w-4 text-brand-600 shrink-0" />
          <span className="text-xs font-bold uppercase tracking-wide text-[#181816]">
            {t('loyalty.checkout.title')}
          </span>
          {!selectedCustomer && (
            <span className="rounded bg-[#F6F5F1] border border-[#E5E3DC] px-1.5 py-0.5 text-[10px] font-medium text-stone-500">
              {t('loyalty.checkout.optional')}
            </span>
          )}
        </div>
        {selectedCustomer && (
          <button
            type="button"
            onClick={handleClearCustomer}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-stone-500 hover:bg-stone-100 hover:text-stone-800"
            data-testid="loyalty-clear-customer-btn"
          >
            <X className="h-3.5 w-3.5" />
            {t('loyalty.checkout.clear')}
          </button>
        )}
      </div>

      {/* Unselected: Lookup & Quick Register */}
      {!selectedCustomer && (
        <div className="space-y-2.5">
          <div className="flex gap-2">
            <PhoneCountryInput
              countryCode={searchCountryCode}
              onCountryCodeChange={setSearchCountryCode}
              localNumber={phoneQuery}
              onLocalNumberChange={(val) => {
                setPhoneQuery(val);
                setLookupError(null);
              }}
              defaultCountryCode={defaultCountryCode}
              language={language}
              size="sm"
              className="flex-1 min-w-0"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.stopPropagation();
                  void runLookup(searchCountryCode, phoneQuery, true);
                }
              }}
              selectTestId="loyalty-phone-country-select"
              inputTestId="loyalty-phone-input"
            />
            <button
              type="button"
              disabled={searching}
              onClick={() => void runLookup(searchCountryCode, phoneQuery, true)}
              className="shrink-0 rounded-lg border border-[#E5E3DC] bg-[#F6F5F1] px-3 py-1.5 text-xs font-semibold text-stone-700 hover:border-stone-400 hover:bg-stone-100 disabled:opacity-50"
              data-testid="loyalty-search-btn"
            >
              {searching ? t('loyalty.checkout.searching') : t('loyalty.checkout.search')}
            </button>
          </div>

          {lookupError && (
            <p className="text-xs font-medium text-red-600">{lookupError}</p>
          )}

          {lookupNotFound && (
            <div
              className="rounded-lg border border-amber-200 bg-[#FBF6E8]/70 p-3 space-y-2.5"
              data-testid="loyalty-quick-register"
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-950">
                <UserPlus className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                <span>{t('loyalty.checkout.notFound')}</span>
              </div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-600">
                {t('loyalty.checkout.quickRegister')}
              </p>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <PhoneCountryInput
                    countryCode={regCountryCode}
                    onCountryCodeChange={setRegCountryCode}
                    localNumber={regPhone}
                    onLocalNumberChange={(val) => {
                      setRegPhone(val);
                      setRegError(null);
                    }}
                    defaultCountryCode={defaultCountryCode}
                    language={language}
                    size="sm"
                    selectTestId="loyalty-reg-phone-country-select"
                    inputTestId="loyalty-reg-phone"
                  />
                </div>
                <input
                  type="text"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder={t('loyalty.checkout.nameOptional')}
                  className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-[#181816] placeholder:text-stone-400 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                  data-testid="loyalty-reg-name"
                />
                <input
                  type="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder={t('loyalty.checkout.emailOptional')}
                  className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-[#181816] placeholder:text-stone-400 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                  data-testid="loyalty-reg-email"
                />
                <input
                  type="date"
                  value={regBirthday}
                  onChange={(e) => setRegBirthday(e.target.value)}
                  title={t('loyalty.checkout.birthdayOptional')}
                  aria-label={t('loyalty.checkout.birthdayOptional')}
                  className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-[#181816] focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                  data-testid="loyalty-reg-birthday"
                />
              </div>

              <label className="flex items-start gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={regOptIn}
                  onChange={(e) => setRegOptIn(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 rounded border-stone-300 text-brand-600 focus:ring-brand-500"
                  data-testid="loyalty-reg-optin"
                />
                <span className="text-[11px] leading-snug text-stone-700">
                  {t('loyalty.checkout.whatsappOptIn')}
                </span>
              </label>

              {regError && <p className="text-xs font-medium text-red-600">{regError}</p>}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={regSaving}
                  onClick={() => void handleQuickRegister()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#161614] px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-800 disabled:opacity-50"
                  data-testid="loyalty-reg-save-btn"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {regSaving ? t('common.saving') : t('loyalty.checkout.saveCustomer')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Selected customer summary & reward prompt */}
      {selectedCustomer && preview && (
        <div className="space-y-3" data-testid="loyalty-selected-customer">
          {/* Customer identity + opt-in status */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-[#181816]">
                {selectedCustomer.name || selectedCustomer.phone}
              </p>
              {selectedCustomer.name && (
                <p className="font-mono text-[11px] text-stone-500">
                  {selectedCustomer.phone}
                </p>
              )}
            </div>
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                selectedCustomer.whatsappOptIn
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-stone-200 bg-stone-50 text-stone-500'
              }`}
            >
              <MessageCircle className="h-3 w-3" />
              {selectedCustomer.whatsappOptIn
                ? t('loyalty.checkout.optInActive')
                : t('loyalty.checkout.optInMissing')}
            </span>
          </div>

          {/* Progress bar + numbers */}
          <div className="space-y-1.5 rounded-lg bg-[#F6F5F1] border border-[#E5E3DC] p-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-stone-600">
                {t('loyalty.checkout.progressLabel')}
              </span>
              <span className="font-mono font-bold tabular-nums text-[#181816]">
                {formatMoney(preview.remainingAfter)} / {formatMoney(threshold)}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-stone-200">
              <div
                className="h-full rounded-full bg-brand-600 transition-all duration-300"
                style={{ width: `${preview.progressPct}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-600">
              <span className="font-medium text-stone-700">
                {t('loyalty.checkout.rewardsAvailable', {
                  count: preview.availableAfterEarn,
                })}
              </span>
              {preview.unlockedNow > 0 && (
                <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-800">
                  <Sparkles className="h-3 w-3" />
                  {t('loyalty.checkout.willUnlock', { count: preview.unlockedNow })}
                </span>
              )}
              {threshold > 0 && (
                <span className="font-mono tabular-nums text-stone-500">
                  {t('loyalty.checkout.remainingAfter', {
                    amount: formatMoney(Math.max(0, threshold - preview.remainingAfter)),
                  })}
                </span>
              )}
            </div>
          </div>

          {/* Reward prompt banner */}
          {preview.availableAfterEarn > 0 && (
            <div
              className="rounded-lg border border-brand-200 bg-brand-50/70 p-3 space-y-2.5"
              data-testid="loyalty-reward-prompt"
            >
              <div className="flex items-start gap-2">
                <Gift className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <p className="text-xs font-bold text-brand-900">
                      {t('loyalty.checkout.rewardPromptTitle')}
                    </p>
                    <span className="rounded-full bg-brand-100 px-2 py-0.5 font-mono text-[10px] font-bold text-brand-900">
                      {t('loyalty.checkout.rewardsAvailable', {
                        count: Math.max(0, preview.remainingRedeemable),
                      })}
                    </span>
                  </div>
                  <p className="text-[11px] text-brand-800">
                    {t('loyalty.checkout.rewardPromptBody')}
                  </p>
                </div>
              </div>

              {resolvedRewardProducts.length === 0 ? (
                <p className="text-[11px] text-stone-600">
                  {t('loyalty.checkout.noRewardProducts')}
                </p>
              ) : (
                <div className="space-y-1.5">
                  {resolvedRewardProducts.map(({ product, qtyMilli }) => {
                    const zeroAllowed =
                      preview.remainingRedeemable > 0 && canZeroCartItem(product, qtyMilli);
                    const addAllowed = preview.remainingRedeemable > 0;
                    return (
                      <div
                        key={product.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-brand-100 bg-white px-2.5 py-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-[#181816]">
                            {product.name}{' '}
                            <span className="font-mono text-[11px] font-normal text-stone-500">
                              × {formatQtyMilli(qtyMilli, product.unit)}
                            </span>
                          </p>
                          <p className="font-mono text-[10px] text-stone-400 tabular-nums">
                            {formatMoney(calculateLineTotalCents(qtyMilli, product.priceCents))}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {zeroAllowed && (
                            <button
                              type="button"
                              onClick={() => handleAddReward(product, qtyMilli, 'zero_cart')}
                              className="rounded-md border border-brand-300 bg-brand-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-brand-700"
                              data-testid={`loyalty-zero-cart-${product.id}`}
                            >
                              {t('loyalty.checkout.zeroCartItem')}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={!addAllowed}
                            onClick={() => handleAddReward(product, qtyMilli, 'add_free')}
                            className="rounded-md border border-[#E5E3DC] bg-[#F6F5F1] px-2 py-1 text-[11px] font-semibold text-stone-700 hover:border-brand-400 hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
                            data-testid={`loyalty-add-free-${product.id}`}
                          >
                            {t('loyalty.checkout.addRewardFree')}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Applied rewards list */}
          {rewardSelections.length > 0 && (
            <div className="space-y-1.5" data-testid="loyalty-applied-rewards">
              {rewardSelections.map((sel) => (
                <div
                  key={sel.id}
                  className="flex items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-xs"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Gift className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                    <span className="truncate font-semibold text-emerald-950">
                      {sel.product.name} ({formatQtyMilli(sel.qtyMilli, sel.product.unit)})
                    </span>
                    <span className="shrink-0 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                      {t('loyalty.checkout.rewardApplied')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveReward(sel.id)}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold text-red-700 hover:bg-red-100 shrink-0"
                    aria-label={t('loyalty.checkout.removeReward')}
                    data-testid={`loyalty-remove-reward-${sel.id}`}
                  >
                    <Trash2 className="h-3 w-3" />
                    <span className="hidden sm:inline">
                      {t('loyalty.checkout.removeReward')}
                    </span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
