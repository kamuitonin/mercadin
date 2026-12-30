import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AuthUser, GuardedMercadinService } from '@mercadin/auth';
import {
  calculateLineTotalCents,
  formatQtyMilli,
  type CashSession,
  type DispatchChannel,
  type MercadinService,
  type Product,
  type SaleWithDetails,
  type SavedPurchaseWithItems,
  type UpdateSaleInput,
} from '@mercadin/core';
import {
  AlertTriangle,
  Barcode,
  Bookmark,
  History,
  Minus,
  Plus,
  Scale,
  Search,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import { WeightKeypadModal } from '../components/WeightKeypadModal';
import { MixedPaymentModal, type ConfirmedPaymentLine } from '../components/MixedPaymentModal';
import { RecentSalesDrawer } from '../components/RecentSalesDrawer';
import {
  SavedPurchaseModal,
  type SavedPurchaseFormValues,
} from '../components/SavedPurchaseModal';
import { useAuth } from '../lib/auth';
import {
  formatPurchaseSummaryText,
  saleToDispatchEntry,
  sendViaWebhook,
} from '../lib/dispatch';
import { useStoreSettings } from '../lib/settings';

interface CartItem {
  product: Product;
  qtyMilli: number;
}

interface PosScreenProps {
  service: MercadinService | GuardedMercadinService;
  products: Product[];
  openSession: CashSession | null;
  recentSales: SaleWithDetails[];
  savedPurchases: SavedPurchaseWithItems[];
  onDataChanged: () => Promise<void>;
  onNavigateToCash: () => void;
  onNotify: (message: string, tone?: 'success' | 'warning' | 'error') => void;
}

export function PosScreen({
  service,
  products,
  openSession,
  recentSales,
  savedPurchases,
  onDataChanged,
  onNavigateToCash,
  onNotify,
}: PosScreenProps) {
  const { settings, formatMoney, getPaymentMethodMeta, language, t } = useStoreSettings();
  const { can } = useAuth();
  const canSell = can('pos.sell');
  const locale = language === 'en' ? 'en-US' : 'pt-BR';

  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [editingDraft, setEditingDraft] = useState<SavedPurchaseWithItems | null>(null);
  const [weightTarget, setWeightTarget] = useState<{
    product: Product;
    initialQtyMilli?: number;
  } | null>(null);
  const [showPayment, setShowPayment] = useState(false);
  const [finalizeDraftTarget, setFinalizeDraftTarget] =
    useState<SavedPurchaseWithItems | null>(null);
  const [showSavedModal, setShowSavedModal] = useState(false);
  const [showRecentSales, setShowRecentSales] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef(search);
  searchRef.current = search;

  const anyOverlayOpen =
    Boolean(weightTarget) ||
    showPayment ||
    Boolean(finalizeDraftTarget) ||
    showSavedModal ||
    showRecentSales;

  const favorites = useMemo(() => products.filter((p) => p.isFavorite), [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return favorites.length > 0 ? favorites : products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.ean && p.ean.toLowerCase().includes(q)),
    );
  }, [products, favorites, search]);

  const filteredProductsRef = useRef(filteredProducts);
  filteredProductsRef.current = filteredProducts;

  const cartTotalCents = useMemo(
    () =>
      cart.reduce(
        (sum, item) => sum + calculateLineTotalCents(item.qtyMilli, item.product.priceCents),
        0,
      ),
    [cart],
  );

  const pendingReviewSalesCount = useMemo(
    () =>
      recentSales.filter(
        (s) => s.status !== 'voided' && s.reviewStatus === 'pending_review',
      ).length,
    [recentSales],
  );

  const headerBadgeCount = savedPurchases.length + pendingReviewSalesCount;

  const addProductToCart = useCallback(
    (product: Product, qtyMilli?: number) => {
      if (product.unit === 'kg' && qtyMilli === undefined) {
        const existing = cart.find((c) => c.product.id === product.id);
        setWeightTarget({ product, initialQtyMilli: existing?.qtyMilli });
        return;
      }

      const delta = qtyMilli ?? 1000;
      setCart((prev) => {
        const idx = prev.findIndex((item) => item.product.id === product.id);
        if (idx === -1) {
          return [...prev, { product, qtyMilli: delta }];
        }
        const next = [...prev];
        if (product.unit === 'kg' && qtyMilli !== undefined) {
          next[idx] = { product, qtyMilli: delta };
        } else {
          next[idx] = { product, qtyMilli: next[idx].qtyMilli + delta };
        }
        return next;
      });
    },
    [cart],
  );

  const lookupAndAddBySearch = useCallback(
    async (rawInput: string) => {
      const raw = rawInput.trim();
      if (!raw) return;

      const byEan = await service.getProductByEan(raw);
      if (byEan) {
        addProductToCart(byEan);
        setSearch('');
        onNotify(t('pos.addedToast', { name: byEan.name }), 'success');
        searchInputRef.current?.focus();
        return;
      }

      const currentFiltered = filteredProductsRef.current;
      if (currentFiltered.length === 1) {
        addProductToCart(currentFiltered[0]);
        setSearch('');
        searchInputRef.current?.focus();
        return;
      }

      onNotify(t('pos.eanNotFound', { ean: raw }), 'warning');
    },
    [addProductToCart, onNotify, service, t],
  );

  // Global barcode scanner listener
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (anyOverlayOpen) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const active = document.activeElement as HTMLElement | null;
      if (active) {
        const tag = active.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          tag === 'BUTTON' ||
          tag === 'A' ||
          active.isContentEditable
        ) {
          return;
        }
      }

      if (e.key === 'Enter') {
        const currentQuery = searchRef.current.trim();
        if (currentQuery.length > 0) {
          e.preventDefault();
          void lookupAndAddBySearch(currentQuery);
        }
        return;
      }

      if (e.key.length === 1) {
        e.preventDefault();
        const input = searchInputRef.current;
        const next = (input ? input.value : searchRef.current) + e.key;
        searchRef.current = next;
        if (input) {
          input.focus();
          input.value = next;
          input.setSelectionRange(next.length, next.length);
        }
        setSearch(next);
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [anyOverlayOpen, lookupAndAddBySearch]);

  const handleSearchKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    await lookupAndAddBySearch(e.currentTarget.value);
  };

  const adjustCartQty = (productId: string, deltaMilli: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.product.id === productId
            ? { ...item, qtyMilli: item.qtyMilli + deltaMilli }
            : item,
        )
        .filter((item) => item.qtyMilli > 0),
    );
  };

  const removeFromCart = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const handleSaveDraft = async (values: SavedPurchaseFormValues) => {
    const items = cart.map((item) => ({
      productId: item.product.id,
      qtyMilli: item.qtyMilli,
    }));

    if (editingDraft) {
      await service.updateSavedPurchase(editingDraft.id, {
        ...values,
        items,
      });
      onNotify(t('pos.updatedDraftSuccess'), 'success');
    } else {
      await service.createSavedPurchase({
        ...values,
        items,
      });
      onNotify(t('pos.savedDraftSuccess'), 'success');
    }

    setCart([]);
    setEditingDraft(null);
    setShowSavedModal(false);
    await onDataChanged();
    searchInputRef.current?.focus();
  };

  const handleEditDraftInPos = (draft: SavedPurchaseWithItems) => {
    const productMap = new Map(products.map((p) => [p.id, p]));
    const loadedCart: CartItem[] = [];
    for (const item of draft.items) {
      const existing = productMap.get(item.productId);
      if (existing) {
        loadedCart.push({ product: existing, qtyMilli: item.qtyMilli });
      } else {
        loadedCart.push({
          product: {
            id: item.productId,
            name: item.productName,
            priceCents: item.unitPriceCents,
            costCents: 0,
            stockMilli: 0,
            unit: item.unit,
            sku: null,
            ean: null,
            minStockMilli: 0,
            isFavorite: false,
            imageUrl: null,
            createdAt: item.createdAt,
            updatedAt: item.updatedAt,
            deletedAt: null,
          },
          qtyMilli: item.qtyMilli,
        });
      }
    }
    setCart(loadedCart);
    setEditingDraft(draft);
    setShowRecentSales(false);
  };

  const handleCancelEditDraft = () => {
    setEditingDraft(null);
    setCart([]);
    searchInputRef.current?.focus();
  };

  const handleConfirmSale = async (payments: ConfirmedPaymentLine[]) => {
    if (!openSession) {
      throw new Error(t('pay.openCashFirst'));
    }

    const mappedPayments = payments.map((p) => ({
      method: p.method,
      amountCents: p.amountCents,
      receivedCents: p.receivedCents,
    }));

    let result;
    if (editingDraft) {
      await service.updateSavedPurchase(editingDraft.id, {
        items: cart.map((item) => ({
          productId: item.product.id,
          qtyMilli: item.qtyMilli,
        })),
      });
      result = await service.finalizeSavedPurchase(editingDraft.id, {
        cashSessionId: openSession.id,
        payments: mappedPayments,
      });
    } else {
      result = await service.createSale({
        cashSessionId: openSession.id,
        items: cart.map((item) => ({
          productId: item.product.id,
          qtyMilli: item.qtyMilli,
        })),
        payments: mappedPayments,
      });
    }

    setCart([]);
    setEditingDraft(null);
    setShowPayment(false);
    await onDataChanged();
    searchInputRef.current?.focus();

    if (result.negativeStockWarnings.length > 0) {
      const names = result.negativeStockWarnings.map((w) => w.productName).join(', ');
      onNotify(t('pos.saleSuccessWarning', { names }), 'warning');
    } else {
      onNotify(t('pos.saleSuccess'), 'success');
    }
  };

  const handleConfirmFinalizeDraft = async (payments: ConfirmedPaymentLine[]) => {
    if (!finalizeDraftTarget) return;
    if (!openSession) {
      throw new Error(t('pay.openCashFirst'));
    }

    const draftId = finalizeDraftTarget.id;
    const result = await service.finalizeSavedPurchase(draftId, {
      cashSessionId: openSession.id,
      payments: payments.map((p) => ({
        method: p.method,
        amountCents: p.amountCents,
        receivedCents: p.receivedCents,
      })),
    });

    if (editingDraft?.id === draftId) {
      setEditingDraft(null);
      setCart([]);
    }
    setFinalizeDraftTarget(null);
    await onDataChanged();
    searchInputRef.current?.focus();

    if (result.negativeStockWarnings.length > 0) {
      const names = result.negativeStockWarnings.map((w) => w.productName).join(', ');
      onNotify(t('pos.saleSuccessWarning', { names }), 'warning');
    } else {
      onNotify(t('pos.saleSuccess'), 'success');
    }
  };

  const handleDiscardDraft = async (draftId: string) => {
    await service.discardSavedPurchase(draftId);
    if (editingDraft?.id === draftId) {
      setEditingDraft(null);
      setCart([]);
    }
    await onDataChanged();
    onNotify(t('pos.discardDraftSuccess'), 'success');
  };

  const handleUpdateSale = async (saleId: string, input: UpdateSaleInput) => {
    await service.updateSale(saleId, input);
    await onDataChanged();
    onNotify(t('sales.editSaleSuccess'), 'success');
  };

  const handleValidateSale = async (sale: SaleWithDetails) => {
    const validatedSale = await service.markSaleReviewStatus(sale.id, 'validated');

    const dispatchConfig = settings.dispatchConfig;
    const webhookUrl = dispatchConfig?.webhookUrl?.trim();
    if (dispatchConfig?.autoSendOnValidate && webhookUrl) {
      const entry = saleToDispatchEntry(validatedSale);
      const summaryText = formatPurchaseSummaryText(entry, {
        storeName: settings.storeName,
        formatMoney,
        formatPaymentLabel: (method) => getPaymentMethodMeta(method).label,
        locale,
        language,
      });
      const recipient =
        validatedSale.customerEmail ||
        dispatchConfig.defaultEmail ||
        validatedSale.customerPhone ||
        dispatchConfig.defaultPhone ||
        null;

      const res = await sendViaWebhook({
        config: dispatchConfig,
        channel: 'webhook',
        recipient,
        subject: `${settings.storeName} — #${validatedSale.id.slice(0, 8).toUpperCase()}`,
        summaryText,
        entries: [entry],
        storeName: settings.storeName,
      });

      if (res.ok) {
        await service.markSaleReviewStatus(validatedSale.id, 'sent', 'webhook');
        await onDataChanged();
        onNotify(t('sendModal.webhookSuccess'), 'success');
        return;
      }

      await onDataChanged();
      onNotify(
        t('sendModal.webhookError', { error: res.error ?? 'Unknown error' }),
        'warning',
      );
      return;
    }

    await onDataChanged();
    onNotify(t('sales.validatedToast'), 'success');
  };

  const handleMarkSalesSent = async (saleIds: string[], channel: DispatchChannel) => {
    await Promise.all(
      saleIds.map((id) => service.markSaleReviewStatus(id, 'sent', channel)),
    );
    await onDataChanged();
  };

  const handleMarkDraftsSent = async (draftIds: string[], channel: DispatchChannel) => {
    await Promise.all(draftIds.map((id) => service.markSavedPurchaseSent(id, channel)));
    await onDataChanged();
  };

  const handleVoidSale = async (saleId: string, reason: string) => {
    await service.voidSale(saleId, reason);
    await onDataChanged();
    onNotify(t('pos.voidSuccess'), 'success');
  };

  const handleVoidSaleWithOverride =
    'voidSaleWithOverride' in service
      ? async (saleId: string, reason: string, authorizer: AuthUser) => {
          await service.voidSaleWithOverride(saleId, reason, authorizer);
          await onDataChanged();
          onNotify(t('pos.voidSuccess'), 'success');
        }
      : undefined;

  const negativeStockInCart = cart.filter(
    (item) => item.product.stockMilli <= 0 || item.qtyMilli > item.product.stockMilli,
  );

  const editingDraftLabel =
    editingDraft?.label?.trim() || (editingDraft ? `#${editingDraft.id.slice(-6)}` : '');

  return (
    <div className="flex h-full flex-col lg:flex-row">
      {/* Left: Warm Paper Workspace */}
      <section className="flex flex-1 flex-col min-w-0 bg-[#F6F5F1] p-4 lg:p-5 gap-4 overflow-hidden">
        {/* Search & Barcode bar */}
        <div className="flex gap-2 shrink-0">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder={t('pos.searchPlaceholder')}
              className="w-full rounded-lg border border-[#E5E3DC] bg-white py-2.5 pl-10 pr-28 text-sm text-[#181816] placeholder:text-stone-400 focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600"
              data-testid="pos-search-input"
            />
            <div className="pointer-events-none absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-1.5 text-stone-400">
              <span className="hidden sm:inline text-[10px] font-medium uppercase tracking-[0.06em] text-emerald-700/80">
                {t('pos.scannerReady')}
              </span>
              <Barcode className="h-4 w-4" />
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowRecentSales(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-[#E5E3DC] bg-white px-3.5 py-2.5 text-[13px] font-semibold text-stone-700 hover:border-stone-400 shrink-0 transition"
            data-testid="open-recent-sales-btn"
          >
            <History className="h-4 w-4 text-stone-500" />
            <span className="hidden sm:inline">{t('pos.recentSales')}</span>
            {headerBadgeCount > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none ${
                  savedPurchases.length > 0
                    ? 'bg-amber-100 text-amber-900 border border-amber-200'
                    : 'bg-stone-100 text-stone-600'
                }`}
                data-testid="pos-drawer-badge"
              >
                {headerBadgeCount}
              </span>
            )}
          </button>
        </div>

        {/* Quiet uppercase kicker */}
        <div className="flex items-center justify-between shrink-0">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-stone-500">
            {search.trim()
              ? t('pos.results', { count: filteredProducts.length })
              : t('pos.favoritesTitle')}
          </h2>
          {search.trim() && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="text-xs font-medium text-brand-700 hover:underline"
            >
              {t('pos.clearSearch')}
            </button>
          )}
        </div>

        {/* Tactile flat product tiles */}
        <div className="grid flex-1 grid-cols-2 gap-2.5 overflow-y-auto pb-2 md:grid-cols-3 xl:grid-cols-3 2xl:grid-cols-4 content-start">
          {filteredProducts.length === 0 ? (
            <div className="col-span-full rounded-lg border border-dashed border-stone-300 bg-white p-10 text-center text-sm text-stone-500">
              {t('pos.noProducts')}
            </div>
          ) : (
            filteredProducts.map((product) => {
              const isOut = product.stockMilli <= 0;
              const isLow = !isOut && product.stockMilli <= product.minStockMilli;
              return (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => addProductToCart(product)}
                  className="group flex min-h-[116px] flex-col justify-between rounded-lg border border-[#E5E3DC] bg-white p-3.5 text-left transition hover:border-stone-400 active:scale-[0.99]"
                  data-testid={`product-card-${product.name}`}
                >
                  <div className="flex items-start gap-2.5">
                    {product.imageUrl && (
                      <img
                        src={product.imageUrl}
                        alt={product.name}
                        className="h-10 w-10 shrink-0 rounded-md object-cover border border-stone-100 bg-stone-50"
                      />
                    )}
                    <div className="flex flex-1 items-start justify-between gap-1.5 min-w-0">
                      <span className="line-clamp-2 text-[13.5px] font-semibold leading-snug text-[#181816] group-hover:text-brand-700">
                        {product.name}
                      </span>
                      {product.unit === 'kg' && (
                        <Scale
                          className="h-3.5 w-3.5 shrink-0 text-stone-400 mt-0.5"
                          aria-label={t('pos.weighedTooltip')}
                        />
                      )}
                    </div>
                  </div>

                  <div className="mt-3 flex items-end justify-between gap-2 pt-2 border-t border-stone-100">
                    <div className="flex items-baseline gap-1 whitespace-nowrap">
                      <span className="font-mono text-[15px] font-bold text-[#181816] tabular-nums whitespace-nowrap">
                        {formatMoney(product.priceCents)}
                      </span>
                      <span className="font-mono text-[10px] text-stone-400">
                        /{product.unit}
                      </span>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1 font-mono text-[11px] font-medium tabular-nums whitespace-nowrap shrink-0 ${
                        isOut
                          ? 'text-red-600'
                          : isLow
                            ? 'text-amber-700'
                            : 'text-stone-400'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          isOut
                            ? 'bg-red-500'
                            : isLow
                              ? 'bg-amber-500'
                              : 'bg-stone-300'
                        }`}
                      />
                      {formatQtyMilli(product.stockMilli, product.unit)}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Right: Docked Register / Receipt Rail */}
      <aside className="flex w-full flex-col bg-white border-t border-[#E5E3DC] lg:border-t-0 lg:border-l lg:w-[400px] shrink-0 lg:h-full">
        {/* Register Header */}
        <div className="flex items-center justify-between border-b border-[#E5E3DC] px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2">
            <ShoppingCart className="h-4 w-4 text-stone-500" />
            <h2 className="text-[13px] font-semibold uppercase tracking-[0.06em] text-stone-700">
              {t('pos.cartTitle')}
            </h2>
            <span className="font-mono text-[11px] font-semibold text-stone-400">
              ({cart.length})
            </span>
          </div>
          {cart.length > 0 && (
            <button
              type="button"
              onClick={() => setCart([])}
              className="text-xs font-medium text-stone-400 hover:text-red-600 transition"
            >
              {t('common.clear')}
            </button>
          )}
        </div>

        {/* Editing Draft Banner */}
        {editingDraft && (
          <div
            className="mx-5 mt-3 flex items-center justify-between gap-2 rounded-md border border-brand-200 bg-brand-50 px-3 py-2 text-xs text-brand-900 shrink-0"
            data-testid="editing-draft-banner"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <Bookmark className="h-3.5 w-3.5 shrink-0 text-brand-700" />
              <span className="truncate font-semibold">
                {t('pos.editingDraftBanner', { label: editingDraftLabel })}
              </span>
            </div>
            <button
              type="button"
              onClick={handleCancelEditDraft}
              className="inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-semibold text-brand-800 hover:bg-brand-100"
              data-testid="cancel-edit-draft-btn"
            >
              <X className="h-3 w-3" />
              {t('pos.cancelEditDraft')}
            </button>
          </div>
        )}

        {/* Non-blocking negative stock notice */}
        {negativeStockInCart.length > 0 && (
          <div
            className="mx-5 mt-3 flex items-start gap-2 rounded-md border border-amber-200 bg-[#FBF6E8] px-3 py-2 text-[12px] text-amber-950 shrink-0"
            data-testid="negative-stock-warning"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
            <div>
              <span className="font-semibold">{t('pos.negativeStockTitle')}</span>{' '}
              {negativeStockInCart.length === 1
                ? t('pos.negativeStockSingle', { name: negativeStockInCart[0].product.name })
                : t('pos.negativeStockMulti', { count: negativeStockInCart.length })}{' '}
              {t('pos.negativeStockNote')}
            </div>
          </div>
        )}

        {/* Cart Receipt Lines */}
        <div className="flex-1 divide-y divide-stone-100 overflow-y-auto px-5 py-2 min-h-[160px]">
          {cart.length === 0 ? (
            <div className="flex h-full min-h-[160px] flex-col items-center justify-center text-center text-sm text-stone-400">
              <p className="max-w-[220px] leading-relaxed">{t('pos.cartEmpty')}</p>
            </div>
          ) : (
            cart.map((item) => {
              const lineTotal = calculateLineTotalCents(
                item.qtyMilli,
                item.product.priceCents,
              );
              const willBeNegative =
                item.product.stockMilli <= 0 || item.qtyMilli > item.product.stockMilli;
              return (
                <div
                  key={item.product.id}
                  className="py-3"
                  data-testid={`cart-item-${item.product.name}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      {item.product.imageUrl && (
                        <img
                          src={item.product.imageUrl}
                          alt={item.product.name}
                          className="h-9 w-9 shrink-0 rounded-md object-cover border border-stone-100"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[13.5px] font-semibold text-[#181816]">
                            {item.product.name}
                          </span>
                          {willBeNegative && (
                            <span className="text-[10px] font-semibold text-amber-700 shrink-0">
                              • {t('pos.lowStockBadge')}
                            </span>
                          )}
                        </div>
                        <p className="font-mono text-[11px] text-stone-400 tabular-nums mt-0.5">
                          {formatMoney(item.product.priceCents)} / {item.product.unit}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-[14px] font-bold text-[#181816] tabular-nums shrink-0">
                      {formatMoney(lineTotal)}
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between">
                    {item.product.unit === 'kg' ? (
                      <button
                        type="button"
                        onClick={() =>
                          setWeightTarget({
                            product: item.product,
                            initialQtyMilli: item.qtyMilli,
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E3DC] bg-[#F6F5F1] px-2.5 py-1 font-mono text-[12px] font-semibold text-stone-700 hover:border-stone-400 tabular-nums"
                      >
                        <Scale className="h-3 w-3 text-stone-500" />
                        {formatQtyMilli(item.qtyMilli, 'kg')}
                        <span className="font-sans font-normal text-stone-500">
                          ({t('pos.editWeight')})
                        </span>
                      </button>
                    ) : (
                      <div className="inline-flex items-center rounded-md border border-[#E5E3DC] bg-[#F6F5F1]">
                        <button
                          type="button"
                          onClick={() => adjustCartQty(item.product.id, -1000)}
                          className="flex h-7 w-7 items-center justify-center text-stone-600 hover:bg-stone-200/70 rounded-l-md"
                          aria-label="-"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="min-w-[40px] text-center font-mono text-[12px] font-semibold text-[#181816] tabular-nums">
                          {formatQtyMilli(item.qtyMilli, 'un')}
                        </span>
                        <button
                          type="button"
                          onClick={() => adjustCartQty(item.product.id, 1000)}
                          className="flex h-7 w-7 items-center justify-center text-stone-600 hover:bg-stone-200/70 rounded-r-md"
                          aria-label="+"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => removeFromCart(item.product.id)}
                      className="rounded-md p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600 transition"
                      aria-label={t('common.remove')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Receipt Footer with dashed hairline */}
        <div className="border-t border-dashed border-stone-300 bg-white px-5 py-4 space-y-2.5 shrink-0">
          <div className="flex items-baseline justify-between">
            <span className="text-[12px] font-semibold uppercase tracking-[0.06em] text-stone-500">
              {t('pos.total')}
            </span>
            <span
              className="font-mono text-2xl font-bold tracking-tight text-[#181816] tabular-nums"
              data-testid="cart-total"
            >
              {formatMoney(cartTotalCents)}
            </span>
          </div>

          {!canSell ? (
            <div className="rounded-lg border border-amber-200 bg-[#FBF6E8] px-4 py-3 text-center text-xs font-medium text-amber-900">
              {t('auth.noPermissionHint')}
            </div>
          ) : (
            <div className="space-y-2">
              {!openSession ? (
                <button
                  type="button"
                  onClick={onNavigateToCash}
                  className="w-full rounded-lg bg-amber-600 px-4 py-3 text-[14px] font-semibold text-white hover:bg-amber-700 transition"
                  data-testid="prompt-open-cash-btn"
                >
                  {t('pos.openCashPrompt')}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={cart.length === 0}
                  onClick={() => setShowPayment(true)}
                  className="w-full rounded-lg bg-brand-600 px-4 py-3 text-[14px] font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-40 transition"
                  data-testid="checkout-btn"
                >
                  {t('pos.checkout', { total: formatMoney(cartTotalCents) })}
                </button>
              )}

              <button
                type="button"
                disabled={cart.length === 0}
                onClick={() => setShowSavedModal(true)}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#E5E3DC] bg-[#F6F5F1] px-4 py-2 text-[13px] font-semibold text-stone-700 hover:border-stone-400 hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-40 transition"
                data-testid="save-pending-btn"
              >
                <Bookmark className="h-3.5 w-3.5 text-stone-500" />
                {editingDraft ? t('pos.updateSaved') : t('pos.savePending')}
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Modals */}
      {weightTarget && (
        <WeightKeypadModal
          product={weightTarget.product}
          initialQtyMilli={weightTarget.initialQtyMilli}
          onConfirm={(qtyMilli) => {
            addProductToCart(weightTarget.product, qtyMilli);
            setWeightTarget(null);
          }}
          onClose={() => setWeightTarget(null)}
        />
      )}

      {showSavedModal && (
        <SavedPurchaseModal
          mode={editingDraft ? 'edit' : 'create'}
          initialValues={
            editingDraft
              ? {
                  label: editingDraft.label,
                  customerName: editingDraft.customerName,
                  customerEmail: editingDraft.customerEmail,
                  customerPhone: editingDraft.customerPhone,
                  notes: editingDraft.notes,
                }
              : undefined
          }
          itemCount={cart.length}
          totalCents={cartTotalCents}
          onSave={handleSaveDraft}
          onClose={() => setShowSavedModal(false)}
        />
      )}

      {showPayment && (
        <MixedPaymentModal
          totalCents={cartTotalCents}
          onConfirm={handleConfirmSale}
          onClose={() => setShowPayment(false)}
        />
      )}

      {finalizeDraftTarget && (
        <MixedPaymentModal
          totalCents={finalizeDraftTarget.totalCents}
          onConfirm={handleConfirmFinalizeDraft}
          onClose={() => setFinalizeDraftTarget(null)}
        />
      )}

      {showRecentSales && (
        <RecentSalesDrawer
          sales={recentSales}
          savedPurchases={savedPurchases}
          products={products}
          openSession={openSession}
          initialTab={savedPurchases.length > 0 ? 'pending' : 'completed'}
          onVoidSale={handleVoidSale}
          onVoidSaleWithOverride={handleVoidSaleWithOverride}
          onUpdateSale={handleUpdateSale}
          onValidateSale={handleValidateSale}
          onMarkSalesSent={handleMarkSalesSent}
          onMarkDraftsSent={handleMarkDraftsSent}
          onEditDraftInPos={handleEditDraftInPos}
          onFinalizeDraft={(draft) => {
            setShowRecentSales(false);
            setFinalizeDraftTarget(draft);
          }}
          onDiscardDraft={handleDiscardDraft}
          onNotify={onNotify}
          onClose={() => setShowRecentSales(false)}
        />
      )}
    </div>
  );
}
