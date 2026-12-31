import { useEffect, useMemo, useRef, useState } from 'react';
import {
  calculateLineTaxCents,
  calculateLineTotalCents,
  formatQtyMilli,
  formatTaxRateBps,
  generateUuidV7,
  type Product,
  type ProductUnit,
  type SaleWithDetails,
  type UpdateSaleInput,
} from '@mercadin/core';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Info,
  Minus,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  centsToInputValue,
  milliToInputValue,
  parseBRLToCents,
  parseQtyToMilli,
} from '../lib/money';
import { useStoreSettings } from '../lib/settings';
import { isEnterKeyEvent } from '../lib/scanner';
import { CameraScannerModal } from './CameraScannerModal';

interface EditableSaleItem {
  key: string;
  productId: string;
  productName: string;
  unit: ProductUnit;
  unitPriceCents: number;
  taxRateBps: number;
  qtyMilli: number;
  qtyInput: string;
}

interface EditablePaymentLine {
  id: string;
  method: string;
  amountInput: string;
  receivedInput: string;
}

interface EditSaleModalProps {
  sale: SaleWithDetails;
  products: Product[];
  onSave: (saleId: string, input: UpdateSaleInput) => Promise<void>;
  onClose: () => void;
}

function normalizeOptional(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function EditSaleModal({ sale, products, onSave, onClose }: EditSaleModalProps) {
  const { formatMoney, settings, getPaymentMethodMeta, language, t } = useStoreSettings();
  const locale = language === 'en' ? 'en-US' : 'pt-BR';
  const productSearchInputRef = useRef<HTMLInputElement>(null);

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const product of products) {
      map.set(product.id, product);
    }
    return map;
  }, [products]);

  const [items, setItems] = useState<EditableSaleItem[]>(() =>
    sale.items.map((item) => ({
      key: generateUuidV7(),
      productId: item.productId,
      productName: item.productName,
      unit: item.unit,
      unitPriceCents: item.unitPriceCents,
      taxRateBps: item.taxRateBps ?? 0,
      qtyMilli: item.qtyMilli,
      qtyInput: milliToInputValue(item.qtyMilli, 3),
    })),
  );
  const [itemsDirty, setItemsDirty] = useState(false);

  const [customerName, setCustomerName] = useState(sale.customerName ?? '');
  const [customerEmail, setCustomerEmail] = useState(sale.customerEmail ?? '');
  const [customerPhone, setCustomerPhone] = useState(sale.customerPhone ?? '');
  const [notes, setNotes] = useState(sale.notes ?? '');

  const [payments, setPayments] = useState<EditablePaymentLine[]>(() =>
    sale.payments.length > 0
      ? sale.payments.map((payment) => ({
          id: generateUuidV7(),
          method: payment.method,
          amountInput: centsToInputValue(payment.amountCents),
          receivedInput: centsToInputValue(payment.receivedCents),
        }))
      : [
          {
            id: generateUuidV7(),
            method: settings.paymentMethods[0]?.id ?? 'cash',
            amountInput: centsToInputValue(sale.totalCents),
            receivedInput: centsToInputValue(sale.totalCents),
          },
        ],
  );
  const [paymentsManuallyEdited, setPaymentsManuallyEdited] = useState(false);

  const [productSearch, setProductSearch] = useState('');
  const [showCameraScanner, setShowCameraScanner] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving && !showCameraScanner) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose, saving, showCameraScanner]);

  const paymentMethodOptions = useMemo(() => {
    const base = [...settings.paymentMethods];
    const knownIds = new Set(base.map((m) => m.id));
    for (const p of payments) {
      if (!knownIds.has(p.method)) {
        const meta = getPaymentMethodMeta(p.method);
        base.push(meta);
        knownIds.add(p.method);
      }
    }
    return base;
  }, [settings.paymentMethods, payments, getPaymentMethodMeta]);

  const effectiveUnitPriceCents = (item: EditableSaleItem): number => {
    if (!itemsDirty) return item.unitPriceCents;
    return productById.get(item.productId)?.priceCents ?? item.unitPriceCents;
  };

  const effectiveTaxRateBps = (item: EditableSaleItem): number => {
    if (!itemsDirty) return item.taxRateBps ?? 0;
    const prod = productById.get(item.productId);
    if (!prod) return item.taxRateBps ?? 0;
    return prod.isTaxable ? (prod.taxRateBps ?? 0) : 0;
  };

  const { computedSubtotalCents, computedTaxCents, computedTotalCents } = useMemo(() => {
    let subtotal = 0;
    let tax = 0;
    for (const item of items) {
      if (item.qtyMilli <= 0) continue;
      const prod = productById.get(item.productId);
      const unitPrice = itemsDirty ? (prod?.priceCents ?? item.unitPriceCents) : item.unitPriceCents;
      const rateBps = itemsDirty
        ? prod
          ? prod.isTaxable
            ? (prod.taxRateBps ?? 0)
            : 0
          : (item.taxRateBps ?? 0)
        : (item.taxRateBps ?? 0);
      const lineSub = calculateLineTotalCents(item.qtyMilli, unitPrice);
      const lineTax = calculateLineTaxCents(lineSub, rateBps > 0, rateBps);
      subtotal += lineSub;
      tax += lineTax;
    }
    return {
      computedSubtotalCents: subtotal,
      computedTaxCents: tax,
      computedTotalCents: subtotal + tax,
    };
  }, [items, itemsDirty, productById]);

  // Auto-sync single payment amount when items change and user has not manually diverged it
  useEffect(() => {
    if (!itemsDirty || paymentsManuallyEdited || payments.length !== 1) return;
    const formatted = centsToInputValue(computedTotalCents);
    setPayments((prev) => {
      if (prev.length !== 1) return prev;
      if (prev[0].amountInput === formatted && prev[0].receivedInput === formatted) {
        return prev;
      }
      return [{ ...prev[0], amountInput: formatted, receivedInput: formatted }];
    });
  }, [computedTotalCents, itemsDirty, paymentsManuallyEdited, payments.length]);

  const matchingProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.sku && p.sku.toLowerCase().includes(q)) ||
          (p.ean && p.ean.toLowerCase().includes(q)),
      )
      .slice(0, 8);
  }, [products, productSearch]);

  const parsedPayments = useMemo(
    () =>
      payments.map((line) => {
        const meta = getPaymentMethodMeta(line.method);
        const amountCents = parseBRLToCents(line.amountInput);
        const isCash = meta.isCashDrawer;
        const receivedCents = isCash
          ? (parseBRLToCents(line.receivedInput) ?? amountCents)
          : amountCents;
        return {
          ...line,
          meta,
          isCash,
          amountCents,
          receivedCents,
        };
      }),
    [payments, getPaymentMethodMeta],
  );

  const allocatedCents = parsedPayments.reduce((sum, p) => sum + (p.amountCents ?? 0), 0);
  const totalMismatch = allocatedCents !== computedTotalCents;

  const markItemsDirty = () => {
    setItemsDirty(true);
    setError(null);
  };

  const handleAddProduct = (product: Product) => {
    markItemsDirty();
    setItems((prev) => {
      const idx = prev.findIndex((i) => i.productId === product.id);
      if (idx >= 0) {
        const next = [...prev];
        const nextQty = next[idx].qtyMilli + 1000;
        next[idx] = {
          ...next[idx],
          unitPriceCents: product.priceCents,
          taxRateBps: product.isTaxable ? (product.taxRateBps ?? 0) : 0,
          qtyMilli: nextQty,
          qtyInput: milliToInputValue(nextQty, 3),
        };
        return next;
      }
      return [
        ...prev,
        {
          key: generateUuidV7(),
          productId: product.id,
          productName: product.name,
          unit: product.unit,
          unitPriceCents: product.priceCents,
          taxRateBps: product.isTaxable ? (product.taxRateBps ?? 0) : 0,
          qtyMilli: 1000,
          qtyInput: '1',
        },
      ];
    });
    setProductSearch('');
  };

  const handleAdjustUnitQty = (key: string, deltaMilli: number) => {
    markItemsDirty();
    setItems((prev) =>
      prev.map((item) => {
        if (item.key !== key) return item;
        const nextQty = Math.max(1000, item.qtyMilli + deltaMilli);
        return {
          ...item,
          qtyMilli: nextQty,
          qtyInput: milliToInputValue(nextQty, 3),
        };
      }),
    );
  };

  const handleKgInputChange = (key: string, raw: string) => {
    markItemsDirty();
    const parsed = parseQtyToMilli(raw, false);
    setItems((prev) =>
      prev.map((item) =>
        item.key === key
          ? { ...item, qtyInput: raw, qtyMilli: parsed ?? 0 }
          : item,
      ),
    );
  };

  const handleRemoveItem = (key: string) => {
    markItemsDirty();
    setItems((prev) => prev.filter((item) => item.key !== key));
  };

  const handleUpdatePayment = (id: string, patch: Partial<EditablePaymentLine>) => {
    setError(null);
    if (patch.amountInput !== undefined || patch.receivedInput !== undefined) {
      setPaymentsManuallyEdited(true);
    }
    setPayments((prev) =>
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

  const handleAddPayment = () => {
    setError(null);
    setPaymentsManuallyEdited(true);
    const rem = Math.max(0, computedTotalCents - allocatedCents);
    const formatted = centsToInputValue(rem);
    const fallbackMethod =
      settings.paymentMethods.find((m) => m.enabled)?.id ??
      settings.paymentMethods[0]?.id ??
      'cash';
    setPayments((prev) => [
      ...prev,
      {
        id: generateUuidV7(),
        method: fallbackMethod,
        amountInput: formatted,
        receivedInput: formatted,
      },
    ]);
  };

  const handleRemovePayment = (id: string) => {
    if (payments.length <= 1) return;
    setError(null);
    setPaymentsManuallyEdited(true);
    setPayments((prev) => prev.filter((p) => p.id !== id));
  };

  const handleAutoMatchTotal = () => {
    setError(null);
    if (payments.length === 0) return;
    const otherSum = parsedPayments
      .slice(0, -1)
      .reduce((sum, line) => sum + (line.amountCents ?? 0), 0);
    const lastIndex = payments.length - 1;
    const target = Math.max(0, computedTotalCents - otherSum);
    const formatted = centsToInputValue(target);
    setPayments((prev) =>
      prev.map((line, idx) =>
        idx === lastIndex
          ? { ...line, amountInput: formatted, receivedInput: formatted }
          : line,
      ),
    );
    if (payments.length === 1) {
      setPaymentsManuallyEdited(false);
    }
  };

  const submitProductSearch = (rawInput?: string): boolean => {
    const query = (rawInput ?? productSearch).trim().toLowerCase();
    if (!query) return false;
    const exact = products.find(
      (p) => p.ean && p.ean.toLowerCase() === query,
    );
    if (exact) {
      handleAddProduct(exact);
      return true;
    }
    const matches = products.filter(
      (p) =>
        p.name.toLowerCase().includes(query) ||
        (p.sku && p.sku.toLowerCase().includes(query)) ||
        (p.ean && p.ean.toLowerCase().includes(query)),
    );
    if (matches.length === 1) {
      handleAddProduct(matches[0]);
      return true;
    }
    return false;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (document.activeElement === productSearchInputRef.current) {
      submitProductSearch(productSearchInputRef.current?.value);
      return;
    }
    if (items.length === 0) {
      setError(t('editSale.emptyItemsError'));
      return;
    }

    for (const item of items) {
      if (!Number.isInteger(item.qtyMilli) || item.qtyMilli <= 0) {
        setError(t('editSale.invalidQtyError'));
        return;
      }
    }

    const validatedPayments: Array<{
      method: string;
      amountCents: number;
      receivedCents: number;
    }> = [];

    for (const line of parsedPayments) {
      if (line.amountCents === null || line.amountCents <= 0) {
        setError(
          t('editSale.totalMismatch', {
            allocated: formatMoney(allocatedCents),
            total: formatMoney(computedTotalCents),
          }),
        );
        return;
      }
      const receivedCents = line.isCash ? (line.receivedCents ?? line.amountCents) : line.amountCents;
      if (line.isCash && receivedCents < line.amountCents) {
        setError(t('pay.receivedLessError'));
        return;
      }
      validatedPayments.push({
        method: line.method,
        amountCents: line.amountCents,
        receivedCents,
      });
    }

    const sumPayments = validatedPayments.reduce((sum, p) => sum + p.amountCents, 0);
    if (sumPayments !== computedTotalCents) {
      setError(
        t('editSale.totalMismatch', {
          allocated: formatMoney(sumPayments),
          total: formatMoney(computedTotalCents),
        }),
      );
      return;
    }

    const input: UpdateSaleInput = {
      customerName: normalizeOptional(customerName),
      customerEmail: normalizeOptional(customerEmail),
      customerPhone: normalizeOptional(customerPhone),
      notes: normalizeOptional(notes),
      payments: validatedPayments,
    };

    if (itemsDirty) {
      input.items = items.map((item) => ({
        productId: item.productId,
        qtyMilli: item.qtyMilli,
      }));
    }

    setSaving(true);
    setError(null);
    try {
      await onSave(sale.id, input);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#161614]/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={t('editSale.title')}
      data-testid="edit-sale-modal"
    >
      <form
        onSubmit={handleSubmit}
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-[#E5E3DC] bg-white shadow-xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E5E3DC] px-5 py-4 shrink-0">
          <div>
            <h2 className="text-base font-bold text-[#181816]">{t('editSale.title')}</h2>
            <p className="text-xs text-stone-500 font-mono tabular-nums mt-0.5">
              #{sale.id.slice(-6)} · {formatMoney(computedTotalCents)}
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
            aria-label={t('common.close')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto bg-[#F6F5F1]/40 p-5">
          {/* ADR 003 Stock Ledger Notice */}
          <div className="flex items-start gap-2 rounded-md border border-[#E5E3DC] bg-[#FBF6E8] px-3 py-2 text-xs text-amber-950">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
            <span>{t('editSale.stockLedgerNote')}</span>
          </div>

          {/* Items Section */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-stone-500">
                {t('editSale.itemsSection')} ({items.length})
              </h3>
              <span className="font-mono text-sm font-bold text-[#181816] tabular-nums">
                {formatMoney(computedTotalCents)}
              </span>
            </div>

            {/* Search / Add Product */}
            <div className="relative">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                  <input
                    ref={productSearchInputRef}
                    type="text"
                    value={productSearch}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw.includes('\r') || raw.includes('\n')) {
                        const cleaned = raw.replace(/[\r\n]+/g, '');
                        setProductSearch(cleaned);
                        submitProductSearch(cleaned);
                        return;
                      }
                      setProductSearch(raw);
                    }}
                    onKeyDown={(e) => {
                      if (isEnterKeyEvent(e.nativeEvent)) {
                        e.preventDefault();
                        submitProductSearch(e.currentTarget.value);
                      }
                    }}
                    enterKeyHint="search"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    placeholder={t('editSale.addProductPlaceholder')}
                    className="w-full rounded-lg border border-[#E5E3DC] bg-white py-2 pl-9 pr-3 text-sm text-[#181816] placeholder:text-stone-400 focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600"
                    data-testid="edit-sale-product-search"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setShowCameraScanner(true)}
                  aria-label={t('scanner.openCamera')}
                  title={t('scanner.openCamera')}
                  className="inline-flex items-center justify-center rounded-lg border border-[#E5E3DC] bg-white px-3 py-2 text-stone-700 hover:border-brand-600 hover:text-brand-700 shrink-0 transition"
                  data-testid="edit-sale-camera-scan-btn"
                >
                  <Camera className="h-4 w-4" />
                </button>
              </div>
              {matchingProducts.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-52 overflow-y-auto rounded-lg border border-[#E5E3DC] bg-white shadow-lg">
                  {matchingProducts.map((product) => (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => handleAddProduct(product)}
                      className="flex w-full items-center justify-between gap-2 border-b border-stone-100 px-3 py-2 text-left text-sm hover:bg-[#F6F5F1] last:border-b-0"
                    >
                      <span className="truncate font-medium text-[#181816]">
                        {product.name}
                      </span>
                      <span className="font-mono text-xs font-semibold text-stone-600 tabular-nums shrink-0">
                        {formatMoney(product.priceCents)}/{product.unit}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Item Rows */}
            <div className="divide-y divide-stone-100 rounded-lg border border-[#E5E3DC] bg-white">
              {items.length === 0 ? (
                <p className="p-4 text-center text-xs text-stone-500">
                  {t('editSale.emptyItemsError')}
                </p>
              ) : (
                items.map((item) => {
                  const unitPrice = effectiveUnitPriceCents(item);
                  const rateBps = effectiveTaxRateBps(item);
                  const lineTotal =
                    item.qtyMilli > 0 ? calculateLineTotalCents(item.qtyMilli, unitPrice) : 0;
                  const lineTax = calculateLineTaxCents(lineTotal, rateBps > 0, rateBps);
                  return (
                    <div
                      key={item.key}
                      className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-[#181816]">
                          {item.productName}
                        </p>
                        <p className="font-mono text-[11px] text-stone-400 tabular-nums">
                          {formatMoney(unitPrice)} / {item.unit}
                          {lineTax > 0 && (
                            <span className="ml-1.5 font-semibold text-amber-700">
                              +{formatMoney(lineTax)} ({formatTaxRateBps(rateBps, locale)})
                            </span>
                          )}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        {item.unit === 'kg' ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={item.qtyInput}
                              onChange={(e) => handleKgInputChange(item.key, e.target.value)}
                              className="w-20 rounded-md border border-[#E5E3DC] bg-[#F6F5F1] px-2 py-1 text-right font-mono text-xs font-semibold text-[#181816] tabular-nums focus:border-brand-600 focus:bg-white focus:outline-none"
                              aria-label={item.productName}
                            />
                            <span className="font-mono text-[11px] text-stone-500">kg</span>
                          </div>
                        ) : (
                          <div className="inline-flex items-center rounded-md border border-[#E5E3DC] bg-[#F6F5F1]">
                            <button
                              type="button"
                              onClick={() => handleAdjustUnitQty(item.key, -1000)}
                              className="flex h-7 w-7 items-center justify-center text-stone-600 hover:bg-stone-200/70 rounded-l-md"
                              aria-label="-"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="min-w-[38px] text-center font-mono text-xs font-semibold text-[#181816] tabular-nums">
                              {formatQtyMilli(item.qtyMilli, 'un')}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleAdjustUnitQty(item.key, 1000)}
                              className="flex h-7 w-7 items-center justify-center text-stone-600 hover:bg-stone-200/70 rounded-r-md"
                              aria-label="+"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}

                        <span className="min-w-[74px] text-right font-mono text-xs font-bold text-[#181816] tabular-nums">
                          {formatMoney(lineTotal)}
                        </span>

                        <button
                          type="button"
                          onClick={() => handleRemoveItem(item.key)}
                          className="rounded-md p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600"
                          aria-label={t('common.remove')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
              {items.length > 0 && computedTaxCents > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F6F5F1]/60 px-3.5 py-2 text-xs text-stone-600 font-mono tabular-nums">
                  <span>
                    {t('pos.subtotal')}: {formatMoney(computedSubtotalCents)}
                  </span>
                  <span className="font-semibold text-amber-800">
                    {t('pos.taxes')}: +{formatMoney(computedTaxCents)}
                  </span>
                  <span className="font-bold text-[#181816]">
                    {t('pos.total')}: {formatMoney(computedTotalCents)}
                  </span>
                </div>
              )}
            </div>
          </section>

          {/* Customer & Notes */}
          <section className="space-y-3">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-stone-500">
              {t('editSale.customerSection')}
            </h3>
            <div className="rounded-lg border border-[#E5E3DC] bg-white p-3.5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  {t('savedModal.customerName')}
                </label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder={t('savedModal.customerNamePlaceholder')}
                  className="w-full rounded-lg border border-[#E5E3DC] bg-white px-3 py-1.5 text-sm text-[#181816] placeholder:text-stone-400 focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    {t('savedModal.customerEmail')}
                  </label>
                  <input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder={t('savedModal.customerEmailPlaceholder')}
                    className="w-full rounded-lg border border-[#E5E3DC] bg-white px-3 py-1.5 text-sm text-[#181816] placeholder:text-stone-400 focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    {t('savedModal.customerPhone')}
                  </label>
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder={t('savedModal.customerPhonePlaceholder')}
                    className="w-full rounded-lg border border-[#E5E3DC] bg-white px-3 py-1.5 text-sm text-[#181816] placeholder:text-stone-400 focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  {t('savedModal.notes')}
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t('savedModal.notesPlaceholder')}
                  className="w-full resize-none rounded-lg border border-[#E5E3DC] bg-white px-3 py-1.5 text-sm text-[#181816] placeholder:text-stone-400 focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600"
                />
              </div>
            </div>
          </section>

          {/* Payments Section */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-stone-500">
                {t('editSale.paymentsSection')}
              </h3>
              <div className="flex items-center gap-2">
                {totalMismatch && (
                  <button
                    type="button"
                    onClick={handleAutoMatchTotal}
                    className="rounded-md border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-100"
                    data-testid="edit-sale-auto-match-btn"
                  >
                    {t('editSale.autoMatchTotal')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleAddPayment}
                  className="inline-flex items-center gap-1 rounded-md border border-[#E5E3DC] bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-[#F6F5F1]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t('editSale.addPayment')}
                </button>
              </div>
            </div>

            <div className="space-y-2.5">
              {parsedPayments.map((line, idx) => (
                <div
                  key={line.id}
                  className="grid grid-cols-1 gap-2.5 rounded-lg border border-[#E5E3DC] bg-white p-3 sm:grid-cols-12 sm:items-end"
                >
                  <div className={line.isCash ? 'sm:col-span-4' : 'sm:col-span-7'}>
                    <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                      {t('editSale.method')}
                    </label>
                    <select
                      value={line.method}
                      onChange={(e) =>
                        handleUpdatePayment(line.id, {
                          method: e.target.value,
                          receivedInput: line.amountInput,
                        })
                      }
                      className="w-full rounded-lg border border-[#E5E3DC] bg-white px-2.5 py-1.5 text-sm text-[#181816] focus:border-brand-600 focus:outline-none"
                    >
                      {paymentMethodOptions.map((method) => (
                        <option key={method.id} value={method.id}>
                          {method.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className={line.isCash ? 'sm:col-span-3' : 'sm:col-span-4'}>
                    <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                      {t('editSale.amount')}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={line.amountInput}
                      onChange={(e) =>
                        handleUpdatePayment(line.id, { amountInput: e.target.value })
                      }
                      className="w-full rounded-lg border border-[#E5E3DC] bg-white px-2.5 py-1.5 font-mono text-sm font-semibold text-[#181816] tabular-nums focus:border-brand-600 focus:outline-none"
                      data-testid={`edit-sale-payment-amount-${idx}`}
                    />
                  </div>

                  {line.isCash && (
                    <div className="sm:col-span-4">
                      <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                        {t('editSale.received')}
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={line.receivedInput}
                        onChange={(e) =>
                          handleUpdatePayment(line.id, { receivedInput: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#E5E3DC] bg-white px-2.5 py-1.5 font-mono text-sm font-semibold text-[#181816] tabular-nums focus:border-brand-600 focus:outline-none"
                      />
                    </div>
                  )}

                  <div className="flex justify-end sm:col-span-1">
                    {payments.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemovePayment(line.id)}
                        className="rounded-md p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600"
                        title={t('editSale.removePayment')}
                        aria-label={t('editSale.removePayment')}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {totalMismatch && (
              <div className="flex items-center justify-between gap-2 rounded-md border border-amber-200 bg-[#FBF6E8] px-3 py-2 text-xs text-amber-950">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                  <span>
                    {t('editSale.totalMismatch', {
                      allocated: formatMoney(allocatedCents),
                      total: formatMoney(computedTotalCents),
                    })}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleAutoMatchTotal}
                  className="shrink-0 font-semibold text-brand-700 hover:underline"
                >
                  {t('editSale.autoMatchTotal')}
                </button>
              </div>
            )}
          </section>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-[#E5E3DC] bg-white px-5 py-3.5 shrink-0">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg border border-[#E5E3DC] bg-white px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-[#F6F5F1]"
          >
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            disabled={saving || totalMismatch || items.length === 0}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
            data-testid="edit-sale-save-btn"
          >
            <CheckCircle2 className="h-4 w-4" />
            {saving ? t('editSale.saving') : t('editSale.saveChanges')}
          </button>
        </div>
      </form>
      {showCameraScanner && (
        <CameraScannerModal
          continuous={false}
          onScan={(code) => {
            const matched = submitProductSearch(code);
            if (!matched) {
              setProductSearch(code.trim());
            }
            setShowCameraScanner(false);
          }}
          onClose={() => setShowCameraScanner(false)}
        />
      )}
    </div>
  );
}
