import { useState, useEffect, useMemo, useRef } from 'react';
import {
  calculateLineTaxCents,
  calculateLineTotalCents,
  generateUuidV7,
  type Customer,
  type MercadinService,
  type PaymentMethod,
  type Product,
} from '@mercadin/core';
import { CheckCircle2, Gift, Plus, Trash2, X } from 'lucide-react';
import { centsToInputValue, parseBRLToCents } from '../lib/money';
import { getPaymentIconComponent, useStoreSettings } from '../lib/settings';
import {
  LoyaltyCheckoutPanel,
  type LoyaltyRewardSelection,
} from './LoyaltyCheckoutPanel';

export interface PaymentLineDraft {
  id: string;
  method: PaymentMethod;
  amountInput: string;
  receivedInput: string;
}

export interface ConfirmedPaymentLine {
  method: PaymentMethod;
  amountCents: number;
  receivedCents: number;
}

export interface LoyaltyCheckoutPayload {
  customerId: string | null;
  rewardItems: Array<{
    productId: string;
    qtyMilli: number;
    mode: 'add_free' | 'zero_cart';
  }>;
}

interface MixedPaymentModalProps {
  totalCents: number;
  subtotalCents?: number;
  taxCents?: number;
  onConfirm: (payments: ConfirmedPaymentLine[]) => Promise<void>;
  onClose: () => void;
  service?: MercadinService;
  products?: Product[];
  cartItems?: Array<{ product: Product; qtyMilli: number }>;
  onConfirmWithLoyalty?: (
    payments: ConfirmedPaymentLine[],
    loyalty: LoyaltyCheckoutPayload,
  ) => Promise<void>;
}

export function MixedPaymentModal({
  totalCents,
  subtotalCents,
  taxCents,
  onConfirm,
  onClose,
  service,
  products,
  cartItems,
  onConfirmWithLoyalty,
}: MixedPaymentModalProps) {
  const {
    settings,
    formatMoney,
    currencySymbol,
    enabledPaymentMethods,
    getPaymentMethodMeta,
    t,
  } = useStoreSettings();

  const defaultMethod = enabledPaymentMethods[0]?.id ?? 'cash';

  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [rewardSelections, setRewardSelections] = useState<LoyaltyRewardSelection[]>([]);

  const { effectiveSubtotalCents, effectiveTaxCents, effectiveTotalCents, zeroCartDiscountCents } =
    useMemo(() => {
      const zeroRewards = rewardSelections.filter((sel) => sel.mode === 'zero_cart');
      if (zeroRewards.length === 0) {
        const baseTax = taxCents ?? 0;
        const baseSubtotal = subtotalCents ?? Math.max(0, totalCents - baseTax);
        return {
          effectiveSubtotalCents: baseSubtotal,
          effectiveTaxCents: baseTax,
          effectiveTotalCents: totalCents,
          zeroCartDiscountCents: 0,
        };
      }

      if (cartItems && cartItems.length > 0) {
        const deductByProduct = new Map<string, number>();
        for (const reward of zeroRewards) {
          deductByProduct.set(
            reward.product.id,
            (deductByProduct.get(reward.product.id) ?? 0) + reward.qtyMilli,
          );
        }
        let sub = 0;
        let tax = 0;
        for (const item of cartItems) {
          const deductLeft = deductByProduct.get(item.product.id) ?? 0;
          let paidQty = item.qtyMilli;
          if (deductLeft > 0) {
            const deducted = Math.min(item.qtyMilli, deductLeft);
            deductByProduct.set(item.product.id, deductLeft - deducted);
            paidQty = item.qtyMilli - deducted;
          }
          if (paidQty > 0) {
            const lineSub = calculateLineTotalCents(paidQty, item.product.priceCents);
            const lineTax = calculateLineTaxCents(
              lineSub,
              Boolean(item.product.isTaxable),
              item.product.taxRateBps ?? 0,
            );
            sub += lineSub;
            tax += lineTax;
          }
        }
        const effTotal = sub + tax;
        return {
          effectiveSubtotalCents: sub,
          effectiveTaxCents: tax,
          effectiveTotalCents: effTotal,
          zeroCartDiscountCents: Math.max(0, totalCents - effTotal),
        };
      }

      const discount = zeroRewards.reduce(
        (sum, sel) => sum + calculateLineTotalCents(sel.qtyMilli, sel.product.priceCents),
        0,
      );
      const effTotal = Math.max(0, totalCents - discount);
      const baseTax = taxCents ?? 0;
      return {
        effectiveSubtotalCents: Math.max(0, effTotal - baseTax),
        effectiveTaxCents: baseTax,
        effectiveTotalCents: effTotal,
        zeroCartDiscountCents: discount,
      };
    }, [cartItems, rewardSelections, subtotalCents, taxCents, totalCents]);
  const isStandaloneZeroRedemption =
    effectiveTotalCents === 0 && rewardSelections.length > 0;
  const showLoyaltyPanel = Boolean(
    settings.loyaltyConfig.enabled && service && products,
  );

  const [lines, setLines] = useState<PaymentLineDraft[]>([
    {
      id: generateUuidV7(),
      method: defaultMethod,
      amountInput: centsToInputValue(totalCents),
      receivedInput: centsToInputValue(totalCents),
    },
  ]);
  const prevEffectiveTotalRef = useRef(effectiveTotalCents);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sync single payment line automatically when effectiveTotalCents changes (unless user split into multiple lines)
  useEffect(() => {
    if (prevEffectiveTotalRef.current === effectiveTotalCents) return;
    prevEffectiveTotalRef.current = effectiveTotalCents;
    setLines((prev) => {
      if (prev.length !== 1) return prev;
      const formatted = centsToInputValue(effectiveTotalCents);
      return [{ ...prev[0], amountInput: formatted, receivedInput: formatted }];
    });
  }, [effectiveTotalCents]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose, submitting]);

  const parsedLines = lines.map((line) => {
    const meta = getPaymentMethodMeta(line.method);
    const amountCents = parseBRLToCents(line.amountInput) ?? 0;
    const isCash = meta.isCashDrawer;
    const receivedCents = isCash
      ? parseBRLToCents(line.receivedInput) ?? amountCents
      : amountCents;
    const changeCents =
      isCash && receivedCents > amountCents ? receivedCents - amountCents : 0;
    return { ...line, meta, isCash, amountCents, receivedCents, changeCents };
  });

  const allocatedCents = parsedLines.reduce((sum, l) => sum + l.amountCents, 0);
  const remainingCents = effectiveTotalCents - allocatedCents;
  const totalChangeCents = parsedLines.reduce((sum, l) => sum + l.changeCents, 0);

  const hasInvalidCash = parsedLines.some(
    (l) => l.isCash && l.receivedCents < l.amountCents,
  );
  const canConfirm = isStandaloneZeroRedemption
    ? !submitting
    : remainingCents === 0 &&
      parsedLines.every((l) => l.amountCents > 0) &&
      !hasInvalidCash &&
      !submitting;

  const updateLine = (id: string, patch: Partial<PaymentLineDraft>) => {
    setError(null);
    setLines((prev) =>
      prev.map((line) => {
        if (line.id !== id) return line;
        const next = { ...line, ...patch };
        const meta = getPaymentMethodMeta(next.method);
        if (patch.amountInput !== undefined && meta.isCashDrawer) {
          const prevAmt = parseBRLToCents(line.amountInput);
          const prevRec = parseBRLToCents(line.receivedInput);
          if (prevRec === null || prevRec === prevAmt) {
            next.receivedInput = patch.amountInput;
          }
        }
        return next;
      }),
    );
  };

  const addLine = (method: PaymentMethod) => {
    setError(null);
    const rem = Math.max(0, remainingCents);
    setLines((prev) => [
      ...prev,
      {
        id: generateUuidV7(),
        method,
        amountInput: centsToInputValue(rem),
        receivedInput: centsToInputValue(rem),
      },
    ]);
  };

  const removeLine = (id: string) => {
    if (lines.length <= 1) return;
    setError(null);
    setLines((prev) => prev.filter((l) => l.id !== id));
  };

  const fillRemaining = (id: string) => {
    const line = parsedLines.find((l) => l.id === id);
    if (!line) return;
    const target = Math.max(0, line.amountCents + remainingCents);
    updateLine(id, {
      amountInput: centsToInputValue(target),
      receivedInput: centsToInputValue(target),
    });
  };

  const handleConfirm = async () => {
    if (!canConfirm) return;
    setSubmitting(true);
    setError(null);
    try {
      const mappedPayments: ConfirmedPaymentLine[] = isStandaloneZeroRedemption
        ? []
        : parsedLines.map((l) => ({
            method: l.method,
            amountCents: l.amountCents,
            receivedCents: l.isCash ? l.receivedCents : l.amountCents,
          }));

      if (onConfirmWithLoyalty) {
        await onConfirmWithLoyalty(mappedPayments, {
          customerId: selectedCustomer?.id ?? null,
          rewardItems: rewardSelections.map((sel) => ({
            productId: sel.product.id,
            qtyMilli: sel.qtyMilli,
            mode: sel.mode,
          })),
        });
      } else {
        await onConfirm(mappedPayments);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#161614]/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={t('pay.title')}
      data-testid="payment-modal"
    >
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-lg bg-white shadow-xl border border-[#E5E3DC]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E5E3DC] bg-white px-5 py-4">
          <div>
            <h2 className="text-lg font-bold text-[#181816]">{t('pay.title')}</h2>
            <p className="text-sm text-stone-500">
              {t('pay.saleTotal')}{' '}
              <span className="font-bold text-[#181816] font-mono tabular-nums">
                {formatMoney(effectiveTotalCents)}
              </span>
              {zeroCartDiscountCents > 0 && (
                <span className="ml-2 font-mono text-xs text-stone-400 line-through tabular-nums">
                  {formatMoney(totalCents)}
                </span>
              )}
            </p>
            {effectiveTaxCents > 0 && (
              <p
                className="mt-0.5 text-xs text-stone-500 font-mono tabular-nums"
                data-testid="payment-modal-tax"
              >
                {t('pay.subtotal')}: {formatMoney(effectiveSubtotalCents)} ·{' '}
                <span className="text-amber-800 font-semibold">
                  {t('pay.taxes')}: +{formatMoney(effectiveTaxCents)}
                </span>
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg p-2 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
            aria-label={t('common.close')}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5 bg-[#F6F5F1]/50">
          {showLoyaltyPanel && service && products && (
            <LoyaltyCheckoutPanel
              service={service}
              products={products}
              cartItems={cartItems ?? []}
              paidTotalCents={effectiveTotalCents}
              selectedCustomer={selectedCustomer}
              onSelectCustomer={setSelectedCustomer}
              rewardSelections={rewardSelections}
              onChangeRewardSelections={setRewardSelections}
            />
          )}

          {isStandaloneZeroRedemption ? (
            <div
              className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-sm text-emerald-900"
              data-testid="loyalty-standalone-zero-notice"
            >
              <Gift className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
              <p className="font-medium leading-snug">
                {t('loyalty.checkout.standaloneZeroNotice')}
              </p>
            </div>
          ) : (
            <>
              {/* Quick add buttons */}
              <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">
              {t('pay.addMethod')}
            </span>
            {enabledPaymentMethods.map((method) => {
              const Icon = getPaymentIconComponent(method.icon);
              return (
                <button
                  key={method.id}
                  type="button"
                  onClick={() => addLine(method.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E3DC] bg-white px-3 py-1.5 text-sm font-semibold text-stone-700 transition hover:border-brand-400 hover:text-[#181816]"
                  data-testid={`add-payment-${method.id}`}
                >
                  <Plus className="h-3.5 w-3.5 text-stone-400" />
                  <Icon className="h-4 w-4 text-stone-500" />
                  {method.label}
                </button>
              );
            })}
          </div>

          {/* Payment lines */}
          <div className="space-y-3">
            {parsedLines.map((line, idx) => (
              <div
                key={line.id}
                className="rounded-lg border border-[#E5E3DC] bg-white p-3.5 "
                data-testid={`payment-line-${idx}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {enabledPaymentMethods.map((m) => {
                      const active = line.method === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() =>
                            updateLine(line.id, {
                              method: m.id,
                              receivedInput: line.amountInput,
                            })
                          }
                          className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                            active
                              ? 'bg-[#161614] text-white'
                              : 'bg-[#F6F5F1] text-stone-600 border border-[#E5E3DC] hover:bg-stone-100'
                          }`}
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-1">
                    {remainingCents !== 0 && (
                      <button
                        type="button"
                        onClick={() => fillRemaining(line.id)}
                        className="rounded-md px-2 py-1 text-xs font-semibold text-brand-700 hover:bg-stone-100"
                      >
                        {t('pay.remaining')}
                      </button>
                    )}
                    {lines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeLine(line.id)}
                        className="rounded-lg p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600"
                        aria-label={t('common.remove')}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-stone-600 mb-1">
                      {t('pay.amountToPay', { symbol: currencySymbol })}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={line.amountInput}
                      onChange={(e) => updateLine(line.id, { amountInput: e.target.value })}
                      className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base font-bold text-[#181816] font-mono tabular-nums focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
                      data-testid={`payment-amount-${idx}`}
                    />
                  </div>
                  {line.isCash && (
                    <div>
                      <label className="block text-xs font-medium text-stone-600 mb-1">
                        {t('pay.amountReceived', { symbol: currencySymbol })}
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={line.receivedInput}
                        onChange={(e) => updateLine(line.id, { receivedInput: e.target.value })}
                        className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base font-bold text-[#181816] font-mono tabular-nums focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
                        data-testid={`payment-received-${idx}`}
                      />
                    </div>
                  )}
                </div>

                {line.isCash && line.changeCents > 0 && (
                  <div className="mt-2 flex items-center justify-between rounded-lg bg-[#F6F5F1] border border-[#E5E3DC] px-3 py-1.5 text-sm text-stone-700">
                    <span>{t('pay.lineChange')}</span>
                    <span className="font-bold font-mono tabular-nums text-emerald-700">
                      {formatMoney(line.changeCents)}
                    </span>
                  </div>
                )}
                {line.isCash && line.receivedCents < line.amountCents && (
                  <p className="mt-1.5 text-xs font-medium text-red-600">
                    {t('pay.receivedLessError')}
                  </p>
                )}
              </div>
            ))}
          </div>

          {/* Summary */}
          <div className="rounded-lg border border-[#E5E3DC] bg-white p-4 space-y-2 ">
            <div className="flex justify-between text-sm text-stone-600">
              <span>{t('pay.allocated')}</span>
              <span className="font-semibold font-mono tabular-nums text-[#181816]">
                {formatMoney(allocatedCents)}
              </span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-stone-600">
                {remainingCents >= 0 ? t('pay.due') : t('pay.overpaid')}
              </span>
              <span
                className={`font-bold font-mono tabular-nums ${
                  remainingCents === 0
                    ? 'text-emerald-600'
                    : remainingCents > 0
                      ? 'text-amber-600'
                      : 'text-red-600'
                }`}
                data-testid="payment-remaining"
              >
                {formatMoney(Math.abs(remainingCents))}
              </span>
            </div>
            {totalChangeCents > 0 && (
              <div className="flex justify-between border-t border-stone-100 pt-2 text-lg">
                <span className="font-bold text-[#181816]">{t('pay.change')}</span>
                <span
                  className="font-extrabold text-brand-700 font-mono tabular-nums"
                  data-testid="payment-change"
                >
                  {formatMoney(totalChangeCents)}
                </span>
              </div>
            )}
          </div>
            </>
          )}

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex gap-3 border-t border-[#E5E3DC] bg-white px-5 py-4">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg border border-stone-300 bg-white px-4 py-3 text-sm font-semibold text-stone-700 hover:bg-[#F6F5F1]"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={handleConfirm}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-brand-600 px-5 py-3 text-base font-bold text-white  hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
            data-testid="confirm-sale-btn"
          >
            <CheckCircle2 className="h-5 w-5" />
            {submitting ? t('pay.confirming') : t('pay.confirmBtn')}
          </button>
        </div>
      </div>
    </div>
  );
}
