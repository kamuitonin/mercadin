import { useMemo, useState } from 'react';
import type { AuthUser } from '@mercadin/auth';
import {
  formatQtyMilli,
  type CashSession,
  type DispatchChannel,
  type Product,
  type SaleReviewStatus,
  type SaleWithDetails,
  type SavedPurchaseWithItems,
  type UpdateSaleInput,
} from '@mercadin/core';
import {
  Ban,
  Bookmark,
  CheckCircle2,
  CheckSquare,
  Copy,
  CreditCard,
  History,
  Pencil,
  Send,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import {
  copySummaryToClipboard,
  draftToDispatchEntry,
  formatBatchSummaryText,
  saleToDispatchEntry,
  type DispatchEntry,
} from '../lib/dispatch';
import { formatDateTimeBR } from '../lib/money';
import { useStoreSettings } from '../lib/settings';
import { EditSaleModal } from './EditSaleModal';
import { SendSaleModal } from './SendSaleModal';
import { SupervisorOverrideModal } from './SupervisorOverrideModal';

type DrawerTab = 'pending' | 'completed';
type ReviewFilter = 'all' | SaleReviewStatus;

interface SendTarget {
  entries: DispatchEntry[];
  saleIds: string[];
  draftIds: string[];
}

interface RecentSalesDrawerProps {
  sales: SaleWithDetails[];
  savedPurchases: SavedPurchaseWithItems[];
  products: Product[];
  openSession: CashSession | null;
  initialTab?: DrawerTab;
  onVoidSale: (saleId: string, reason: string) => Promise<void>;
  onVoidSaleWithOverride?: (
    saleId: string,
    reason: string,
    authorizer: AuthUser,
  ) => Promise<void>;
  onUpdateSale: (saleId: string, input: UpdateSaleInput) => Promise<void>;
  onValidateSale: (sale: SaleWithDetails) => Promise<void>;
  onMarkSalesSent: (saleIds: string[], channel: DispatchChannel) => Promise<void>;
  onMarkDraftsSent: (draftIds: string[], channel: DispatchChannel) => Promise<void>;
  onEditDraftInPos: (draft: SavedPurchaseWithItems) => void;
  onFinalizeDraft: (draft: SavedPurchaseWithItems) => void;
  onDiscardDraft: (draftId: string) => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'warning' | 'error') => void;
  onClose: () => void;
}

export function RecentSalesDrawer({
  sales,
  savedPurchases,
  products,
  openSession,
  initialTab,
  onVoidSale,
  onVoidSaleWithOverride,
  onUpdateSale,
  onValidateSale,
  onMarkSalesSent,
  onMarkDraftsSent,
  onEditDraftInPos,
  onFinalizeDraft,
  onDiscardDraft,
  onNotify,
  onClose,
}: RecentSalesDrawerProps) {
  const { settings, formatMoney, getPaymentMethodMeta, t, language } = useStoreSettings();
  const { can } = useAuth();
  const canVoidSale = can('pos.void_sale');
  const locale = language === 'en' ? 'en-US' : 'pt-BR';

  const [activeTab, setActiveTab] = useState<DrawerTab>(
    initialTab ?? (savedPurchases.length > 0 ? 'pending' : 'completed'),
  );
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');

  const [selectMode, setSelectMode] = useState(false);
  const [selectedSaleIds, setSelectedSaleIds] = useState<Set<string>>(() => new Set());
  const [selectedDraftIds, setSelectedDraftIds] = useState<Set<string>>(() => new Set());

  const [voidingId, setVoidingId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [overridePending, setOverridePending] = useState<{
    saleId: string;
    reason: string;
  } | null>(null);

  const [confirmDiscardId, setConfirmDiscardId] = useState<string | null>(null);
  const [discardingId, setDiscardingId] = useState<string | null>(null);
  const [validatingId, setValidatingId] = useState<string | null>(null);

  const [editingSale, setEditingSale] = useState<SaleWithDetails | null>(null);
  const [sendTarget, setSendTarget] = useState<SendTarget | null>(null);

  const filteredSales = useMemo(() => {
    if (reviewFilter === 'all') return sales;
    return sales.filter((sale) => sale.reviewStatus === reviewFilter);
  }, [sales, reviewFilter]);

  const selectedEntries = useMemo(() => {
    const draftEntries = savedPurchases
      .filter((d) => selectedDraftIds.has(d.id))
      .map((d) => draftToDispatchEntry(d));
    const saleEntries = sales
      .filter((s) => selectedSaleIds.has(s.id))
      .map((s) => saleToDispatchEntry(s));
    return [...draftEntries, ...saleEntries];
  }, [savedPurchases, sales, selectedDraftIds, selectedSaleIds]);

  const selectedCount = selectedSaleIds.size + selectedDraftIds.size;

  const toggleSaleSelection = (id: string) => {
    setSelectedSaleIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleDraftSelection = (id: string) => {
    setSelectedDraftIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectPending = () => {
    setSelectMode(true);
    setSelectedDraftIds(new Set(savedPurchases.map((d) => d.id)));
    setSelectedSaleIds(
      new Set(
        sales
          .filter((s) => s.status !== 'voided' && s.reviewStatus === 'pending_review')
          .map((s) => s.id),
      ),
    );
  };

  const handleClearSelection = () => {
    setSelectedSaleIds(new Set());
    setSelectedDraftIds(new Set());
  };

  const handleCopyBatchForAi = async () => {
    if (selectedEntries.length === 0) return;
    const text = formatBatchSummaryText(selectedEntries, {
      storeName: settings.storeName,
      formatMoney,
      formatPaymentLabel: (method) => getPaymentMethodMeta(method).label,
      locale,
      language,
    });
    const ok = await copySummaryToClipboard(text);
    if (ok) {
      onNotify(t('sales.copiedToast'), 'success');
    } else {
      onNotify('Failed to copy text', 'error');
    }
  };

  const handleOpenBatchSend = () => {
    if (selectedEntries.length === 0) return;
    setSendTarget({
      entries: selectedEntries,
      saleIds: Array.from(selectedSaleIds),
      draftIds: Array.from(selectedDraftIds),
    });
  };

  const handleOpenSingleSaleSend = (sale: SaleWithDetails) => {
    setSendTarget({
      entries: [saleToDispatchEntry(sale)],
      saleIds: [sale.id],
      draftIds: [],
    });
  };

  const handleOpenSingleDraftSend = (draft: SavedPurchaseWithItems) => {
    setSendTarget({
      entries: [draftToDispatchEntry(draft)],
      saleIds: [],
      draftIds: [draft.id],
    });
  };

  const handleDispatched = async (channel: DispatchChannel) => {
    if (!sendTarget) return;
    const tasks: Promise<void>[] = [];
    if (sendTarget.saleIds.length > 0) {
      tasks.push(onMarkSalesSent(sendTarget.saleIds, channel));
    }
    if (sendTarget.draftIds.length > 0) {
      tasks.push(onMarkDraftsSent(sendTarget.draftIds, channel));
    }
    await Promise.all(tasks);
  };

  const handleConfirmVoid = async (saleId: string) => {
    const trimmed = reason.trim();
    if (!trimmed) {
      setError(t('sales.voidError'));
      return;
    }
    if (!canVoidSale) {
      if (onVoidSaleWithOverride) {
        setError(null);
        setOverridePending({ saleId, reason: trimmed });
      } else {
        setError(t('auth.noPermissionHint'));
      }
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onVoidSale(saleId, trimmed);
      setVoidingId(null);
      setReason('');
    } catch (err) {
      setError(err instanceof Error ? err.message : t('sales.voidError'));
    } finally {
      setBusy(false);
    }
  };

  const handleOverrideAuthorized = async (authorizer: AuthUser) => {
    if (!overridePending || !onVoidSaleWithOverride) return;
    const { saleId, reason: pendingReason } = overridePending;
    setOverridePending(null);
    setBusy(true);
    setError(null);
    try {
      await onVoidSaleWithOverride(saleId, pendingReason, authorizer);
      setVoidingId(null);
      setReason('');
    } catch (err) {
      setError(err instanceof Error ? err.message : t('sales.voidError'));
    } finally {
      setBusy(false);
    }
  };

  const handleValidate = async (sale: SaleWithDetails) => {
    setValidatingId(sale.id);
    try {
      await onValidateSale(sale);
    } finally {
      setValidatingId(null);
    }
  };

  const handleDiscard = async (draftId: string) => {
    setDiscardingId(draftId);
    try {
      await onDiscardDraft(draftId);
      setConfirmDiscardId(null);
      setSelectedDraftIds((prev) => {
        if (!prev.has(draftId)) return prev;
        const next = new Set(prev);
        next.delete(draftId);
        return next;
      });
    } finally {
      setDiscardingId(null);
    }
  };

  const reviewBadgeMeta = (status: SaleReviewStatus) => {
    switch (status) {
      case 'validated':
        return {
          label: t('sales.reviewValidated'),
          className: 'bg-sky-50 text-sky-700 border border-sky-200',
        };
      case 'sent':
        return {
          label: t('sales.reviewSent'),
          className: 'bg-brand-50 text-brand-700 border border-brand-200',
        };
      case 'pending_review':
      default:
        return {
          label: t('sales.reviewPending'),
          className: 'bg-amber-50 text-amber-800 border border-amber-200',
        };
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#161614]/50 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={t('sales.title')}
      data-testid="recent-sales-drawer"
    >
      <div className="flex h-full w-full max-w-lg flex-col bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E5E3DC] px-5 py-4 shrink-0">
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-stone-600" />
            <h2 className="text-lg font-bold text-[#181816]">{t('sales.title')}</h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setSelectMode((prev) => {
                  const next = !prev;
                  if (!next) handleClearSelection();
                  return next;
                });
              }}
              className={`rounded-md border px-2.5 py-1.5 text-xs font-semibold transition ${
                selectMode
                  ? 'border-[#161614] bg-[#161614] text-white'
                  : 'border-[#E5E3DC] bg-white text-stone-700 hover:border-stone-400'
              }`}
              data-testid="drawer-select-mode-btn"
            >
              {t('sales.selectMode')}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
              aria-label={t('common.close')}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-2 border-b border-[#E5E3DC] bg-white px-4 pt-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('pending')}
            className={`relative pb-2.5 text-xs font-semibold uppercase tracking-[0.06em] transition ${
              activeTab === 'pending'
                ? 'text-[#181816]'
                : 'text-stone-400 hover:text-stone-600'
            }`}
            data-testid="drawer-tab-pending"
          >
            {t('sales.tabPending', { count: savedPurchases.length })}
            {activeTab === 'pending' && (
              <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-brand-600" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('completed')}
            className={`relative pb-2.5 text-xs font-semibold uppercase tracking-[0.06em] transition ${
              activeTab === 'completed'
                ? 'text-[#181816]'
                : 'text-stone-400 hover:text-stone-600'
            }`}
            data-testid="drawer-tab-completed"
          >
            {t('sales.tabCompleted', { count: sales.length })}
            {activeTab === 'completed' && (
              <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-brand-600" />
            )}
          </button>
        </div>

        {/* Batch selection helper bar */}
        {selectMode && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E3DC] bg-[#FBF6E8] px-4 py-2 text-xs shrink-0">
            <span className="font-semibold text-amber-950">
              {t('sales.selectedCount', { count: selectedCount })}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSelectPending}
                className="font-semibold text-brand-700 hover:underline"
              >
                {t('sales.selectPending')}
              </button>
              {selectedCount > 0 && (
                <button
                  type="button"
                  onClick={handleClearSelection}
                  className="font-medium text-stone-600 hover:text-[#181816]"
                >
                  {t('sales.clearSelection')}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Filter pills for completed sales */}
        {activeTab === 'completed' && (
          <div className="flex flex-wrap gap-1.5 border-b border-[#E5E3DC] bg-white px-4 py-2.5 shrink-0">
            {(
              [
                { id: 'all', label: t('sales.filterAll') },
                { id: 'pending_review', label: t('sales.filterPendingReview') },
                { id: 'validated', label: t('sales.filterValidated') },
                { id: 'sent', label: t('sales.filterSent') },
              ] as const
            ).map((pill) => {
              const active = reviewFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setReviewFilter(pill.id)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                    active
                      ? 'bg-[#161614] text-white'
                      : 'bg-[#F6F5F1] text-stone-600 border border-[#E5E3DC] hover:border-stone-400'
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Content List */}
        <div className="flex-1 space-y-3 overflow-y-auto p-4 bg-[#F6F5F1]/60">
          {activeTab === 'pending' ? (
            savedPurchases.length === 0 ? (
              <div className="rounded-lg border border-dashed border-stone-300 bg-white p-8 text-center text-sm text-stone-500">
                <Bookmark className="mx-auto mb-2 h-6 w-6 text-stone-300" />
                {t('sales.emptyPending')}
              </div>
            ) : (
              savedPurchases.map((draft) => {
                const isSelected = selectedDraftIds.has(draft.id);
                const isConfirmingDiscard = confirmDiscardId === draft.id;
                const displayLabel = draft.label?.trim() || `#${draft.id.slice(-6)}`;
                return (
                  <div
                    key={draft.id}
                    className={`rounded-lg border bg-white p-4 transition ${
                      isSelected ? 'border-brand-600 ring-1 ring-brand-600/30' : 'border-[#E5E3DC]'
                    }`}
                    data-testid={`draft-card-${draft.id}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {selectMode && (
                          <button
                            type="button"
                            onClick={() => toggleDraftSelection(draft.id)}
                            className="mt-0.5 text-brand-600 shrink-0"
                            aria-label={displayLabel}
                          >
                            {isSelected ? (
                              <CheckSquare className="h-4 w-4" />
                            ) : (
                              <Square className="h-4 w-4 text-stone-400" />
                            )}
                          </button>
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-base font-bold text-[#181816] tabular-nums">
                              {formatMoney(draft.totalCents)}
                            </span>
                            <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                              {t('pos.pendingBadge')}
                            </span>
                            {draft.sentAt && (
                              <span className="rounded-full border border-brand-200 bg-brand-50 px-2 py-0.5 text-[10px] font-semibold text-brand-700">
                                {draft.sentVia
                                  ? t('sales.sentViaLabel', { channel: draft.sentVia })
                                  : t('sales.reviewSent')}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-xs font-semibold text-stone-800">
                            {displayLabel}
                          </p>
                          <p className="text-[11px] text-stone-500">
                            {formatDateTimeBR(draft.createdAt, locale)}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Customer / Contact / Notes */}
                    {(draft.customerName ||
                      draft.customerEmail ||
                      draft.customerPhone ||
                      draft.notes) && (
                      <div className="mt-2 space-y-0.5 rounded-md border border-stone-100 bg-[#F6F5F1]/70 px-2.5 py-2 text-[11px] text-stone-600">
                        {(draft.customerName || draft.customerEmail || draft.customerPhone) && (
                          <p>
                            <span className="font-semibold text-stone-700">
                              {t('sales.customerLabel')}:
                            </span>{' '}
                            {[draft.customerName, draft.customerEmail, draft.customerPhone]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                        {draft.notes && (
                          <p>
                            <span className="font-semibold text-stone-700">
                              {t('sales.notesLabel')}:
                            </span>{' '}
                            {draft.notes}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Items */}
                    <ul className="mt-2.5 space-y-1 border-t border-stone-100 pt-2 text-xs text-stone-700">
                      {draft.items.map((item) => (
                        <li key={item.id} className="flex justify-between gap-2">
                          <span className="truncate">
                            {formatQtyMilli(item.qtyMilli, item.unit)} × {item.productName}
                          </span>
                          <span className="font-mono font-medium tabular-nums shrink-0">
                            {formatMoney(item.lineTotalCents)}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {draft.taxCents > 0 && (
                      <p className="mt-1.5 text-[11px] text-stone-500 font-mono tabular-nums">
                        {t('sales.subtotal')}: {formatMoney(draft.subtotalCents)} ·{' '}
                        <span className="font-semibold text-amber-800">
                          {t('sales.taxes')}: +{formatMoney(draft.taxCents)}
                        </span>
                      </p>
                    )}

                    {!openSession && (
                      <p className="mt-2 text-[11px] font-medium text-amber-700">
                        {t('sales.openCashToFinalize')}
                      </p>
                    )}

                    {!isConfirmingDiscard ? (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => onEditDraftInPos(draft)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#E5E3DC] bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:border-stone-400"
                          data-testid="draft-edit-in-pos-btn"
                        >
                          <Pencil className="h-3.5 w-3.5 text-stone-500" />
                          {t('sales.editInPosBtn')}
                        </button>
                        <button
                          type="button"
                          disabled={!openSession}
                          onClick={() => onFinalizeDraft(draft)}
                          className="inline-flex items-center gap-1 rounded-md bg-brand-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-45"
                          title={!openSession ? t('sales.openCashToFinalize') : undefined}
                          data-testid="draft-finalize-btn"
                        >
                          <CreditCard className="h-3.5 w-3.5" />
                          {t('sales.finalizeBtn')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenSingleDraftSend(draft)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#E5E3DC] bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:border-stone-400"
                          data-testid="draft-send-btn"
                        >
                          <Send className="h-3.5 w-3.5 text-stone-500" />
                          {t('sales.sendBtn')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDiscardId(draft.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#E5E3DC] bg-white px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:border-red-200 hover:bg-red-50"
                          data-testid="draft-discard-btn"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {t('sales.discardBtn')}
                        </button>
                      </div>
                    ) : (
                      <div className="mt-3 space-y-2 rounded-lg border border-red-200 bg-red-50/70 p-3">
                        <p className="text-xs font-semibold text-red-800">
                          {t('sales.discardConfirm', { label: displayLabel })}
                        </p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={discardingId === draft.id}
                            onClick={() => setConfirmDiscardId(null)}
                            className="rounded-md border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700"
                          >
                            {t('common.cancel')}
                          </button>
                          <button
                            type="button"
                            disabled={discardingId === draft.id}
                            onClick={() => void handleDiscard(draft.id)}
                            className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                            data-testid="draft-confirm-discard-btn"
                          >
                            {t('sales.discardBtn')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )
          ) : filteredSales.length === 0 ? (
            <div className="rounded-lg border border-dashed border-stone-300 bg-white p-8 text-center text-sm text-stone-500">
              {t('sales.empty')}
            </div>
          ) : (
            filteredSales.map((sale) => {
              const isVoided = sale.status === 'voided';
              const isConfirming = voidingId === sale.id;
              const isSelected = selectedSaleIds.has(sale.id);
              const badge = reviewBadgeMeta(sale.reviewStatus);

              return (
                <div
                  key={sale.id}
                  className={`rounded-lg border p-4 transition ${
                    isSelected
                      ? 'border-brand-600 bg-white ring-1 ring-brand-600/30'
                      : isVoided
                        ? 'border-red-200 bg-white'
                        : 'border-[#E5E3DC] bg-white'
                  }`}
                  data-testid={`sale-card-${sale.id}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      {selectMode && (
                        <button
                          type="button"
                          onClick={() => toggleSaleSelection(sale.id)}
                          className="mt-0.5 text-brand-600 shrink-0"
                          aria-label={`#${sale.id.slice(-6)}`}
                        >
                          {isSelected ? (
                            <CheckSquare className="h-4 w-4" />
                          ) : (
                            <Square className="h-4 w-4 text-stone-400" />
                          )}
                        </button>
                      )}
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-base font-bold text-[#181816] tabular-nums">
                            {formatMoney(sale.totalCents)}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              isVoided
                                ? 'border border-red-200 bg-red-50 text-red-700'
                                : 'border border-emerald-200 bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {isVoided ? t('sales.voided') : t('sales.completed')}
                          </span>
                          {!isVoided && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}
                            >
                              {sale.reviewStatus === 'sent' && sale.sentVia
                                ? t('sales.sentViaLabel', { channel: sale.sentVia })
                                : badge.label}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-stone-500">
                          {formatDateTimeBR(sale.createdAt, locale)} · #{sale.id.slice(-6)}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Customer / Contact / Notes */}
                  {(sale.customerName ||
                    sale.customerEmail ||
                    sale.customerPhone ||
                    sale.notes) && (
                    <div className="mt-2 space-y-0.5 rounded-md border border-stone-100 bg-[#F6F5F1]/70 px-2.5 py-2 text-[11px] text-stone-600">
                      {(sale.customerName || sale.customerEmail || sale.customerPhone) && (
                        <p>
                          <span className="font-semibold text-stone-700">
                            {t('sales.customerLabel')}:
                          </span>{' '}
                          {[sale.customerName, sale.customerEmail, sale.customerPhone]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                      {sale.notes && (
                        <p>
                          <span className="font-semibold text-stone-700">
                            {t('sales.notesLabel')}:
                          </span>{' '}
                          {sale.notes}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Items */}
                  <ul className="mt-2.5 space-y-1 border-t border-stone-100 pt-2 text-xs text-stone-700">
                    {sale.items.map((item) => (
                      <li key={item.id} className="flex justify-between gap-2">
                        <span className="truncate">
                          {formatQtyMilli(item.qtyMilli, item.unit)} × {item.productName}
                        </span>
                        <span className="font-mono font-medium tabular-nums shrink-0">
                          {formatMoney(item.lineTotalCents)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {sale.taxCents > 0 && (
                    <p className="mt-1.5 text-[11px] text-stone-500 font-mono tabular-nums">
                      {t('sales.subtotal')}: {formatMoney(sale.subtotalCents)} ·{' '}
                      <span className="font-semibold text-amber-800">
                        {t('sales.taxes')}: +{formatMoney(sale.taxCents)}
                      </span>
                    </p>
                  )}

                  {/* Payments */}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {sale.payments.map((p) => (
                      <span
                        key={p.id}
                        className="rounded-md bg-stone-100 px-2 py-0.5 font-mono text-[11px] font-medium text-stone-700 tabular-nums"
                      >
                        {getPaymentMethodMeta(p.method).label}: {formatMoney(p.amountCents)}
                        {p.changeCents > 0
                          ? ` (${t('sales.changeInline', { amount: formatMoney(p.changeCents) })})`
                          : ''}
                      </span>
                    ))}
                  </div>

                  {isVoided && sale.voidReason && (
                    <p className="mt-2 text-xs font-medium text-red-700">
                      {t('sales.voidReasonLabel')} {sale.voidReason}
                    </p>
                  )}

                  {!isVoided && !isConfirming && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {sale.reviewStatus === 'pending_review' && (
                        <button
                          type="button"
                          disabled={validatingId === sale.id}
                          onClick={() => void handleValidate(sale)}
                          className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-50"
                          data-testid="validate-sale-btn"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {t('sales.validateBtn')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setEditingSale(sale)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#E5E3DC] bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:border-stone-400"
                        data-testid="edit-sale-btn"
                      >
                        <Pencil className="h-3.5 w-3.5 text-stone-500" />
                        {t('sales.editBtn')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenSingleSaleSend(sale)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#E5E3DC] bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:border-stone-400"
                        data-testid="send-sale-btn"
                      >
                        <Send className="h-3.5 w-3.5 text-stone-500" />
                        {t('sales.sendBtn')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setVoidingId(sale.id);
                          setReason('');
                          setError(null);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-[#E5E3DC] bg-white px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:border-red-200 hover:bg-red-50"
                        data-testid="void-sale-btn"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        {t('sales.voidBtn')}
                      </button>
                    </div>
                  )}

                  {!isVoided && isConfirming && (
                    <div className="mt-3 space-y-2 rounded-lg border border-red-200 bg-red-50/60 p-3">
                      <label className="block text-xs font-semibold text-red-800">
                        {t('sales.voidRequired')}
                      </label>
                      <input
                        type="text"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder={t('sales.voidPlaceholder')}
                        className="w-full rounded-lg border border-red-300 bg-white px-3 py-1.5 text-sm focus:border-red-500 focus:outline-none"
                        data-testid="void-reason-input"
                      />
                      {error && <p className="text-xs font-medium text-red-700">{error}</p>}
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setVoidingId(null)}
                          className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700"
                        >
                          {t('common.cancel')}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleConfirmVoid(sale.id)}
                          className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                          data-testid="confirm-void-sale-btn"
                        >
                          {busy ? t('sales.voiding') : t('sales.confirmVoid')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Sticky Batch Action Bar */}
        {selectedCount > 0 && (
          <div className="flex items-center justify-between gap-2 border-t border-[#E5E3DC] bg-[#161614] px-4 py-3 text-white shrink-0">
            <span className="text-xs font-semibold">
              {t('sales.selectedCount', { count: selectedCount })}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyBatchForAi()}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
                data-testid="batch-copy-ai-btn"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                {t('sales.copyForAi')}
              </button>
              <button
                type="button"
                onClick={handleOpenBatchSend}
                className="inline-flex items-center gap-1.5 rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700"
                data-testid="batch-send-btn"
              >
                <Copy className="h-3.5 w-3.5" />
                {t('sales.sendBatch')}
              </button>
            </div>
          </div>
        )}
      </div>

      {editingSale && (
        <EditSaleModal
          sale={editingSale}
          products={products}
          onSave={async (saleId, input) => {
            await onUpdateSale(saleId, input);
            setEditingSale(null);
          }}
          onClose={() => setEditingSale(null)}
        />
      )}

      {sendTarget && (
        <SendSaleModal
          entries={sendTarget.entries}
          onDispatched={handleDispatched}
          onNotify={onNotify}
          onClose={() => setSendTarget(null)}
        />
      )}

      {overridePending && (
        <SupervisorOverrideModal
          requiredPermission="pos.void_sale"
          title={t('auth.overrideVoidTitle')}
          description={t('auth.overrideVoidDesc')}
          onAuthorized={handleOverrideAuthorized}
          onCancel={() => setOverridePending(null)}
        />
      )}
    </div>
  );
}
