import { useEffect, useState } from 'react';
import { Bookmark, Info, X } from 'lucide-react';
import { useStoreSettings } from '../lib/settings';

export interface SavedPurchaseFormValues {
  label: string | null;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  notes: string | null;
}

interface SavedPurchaseModalProps {
  mode: 'create' | 'edit';
  initialValues?: Partial<SavedPurchaseFormValues>;
  itemCount: number;
  totalCents: number;
  onSave: (values: SavedPurchaseFormValues) => Promise<void>;
  onClose: () => void;
}

function normalizeOptional(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function SavedPurchaseModal({
  mode,
  initialValues,
  itemCount,
  totalCents,
  onSave,
  onClose,
}: SavedPurchaseModalProps) {
  const { formatMoney, t } = useStoreSettings();
  const [label, setLabel] = useState(initialValues?.label ?? '');
  const [customerName, setCustomerName] = useState(initialValues?.customerName ?? '');
  const [customerEmail, setCustomerEmail] = useState(initialValues?.customerEmail ?? '');
  const [customerPhone, setCustomerPhone] = useState(initialValues?.customerPhone ?? '');
  const [notes, setNotes] = useState(initialValues?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose, saving]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (itemCount <= 0) {
      setError(t('savedModal.emptyCartError'));
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave({
        label: normalizeOptional(label),
        customerName: normalizeOptional(customerName),
        customerEmail: normalizeOptional(customerEmail),
        customerPhone: normalizeOptional(customerPhone),
        notes: normalizeOptional(notes),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('savedModal.emptyCartError'));
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#161614]/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'edit' ? t('savedModal.titleEdit') : t('savedModal.titleCreate')}
      data-testid="saved-purchase-modal"
    >
      <form
        onSubmit={handleSubmit}
        className="flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-lg border border-[#E5E3DC] bg-white shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-[#E5E3DC] px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#F6F5F1] border border-[#E5E3DC] text-[#181816]">
              <Bookmark className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold text-[#181816]">
                {mode === 'edit' ? t('savedModal.titleEdit') : t('savedModal.titleCreate')}
              </h2>
              <p className="text-xs text-stone-500 font-mono tabular-nums">
                {itemCount} item(s) · {formatMoney(totalCents)}
              </p>
            </div>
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

        <div className="flex-1 space-y-3.5 overflow-y-auto p-5 bg-[#F6F5F1]/40">
          <div className="flex items-start gap-2 rounded-md border border-[#E5E3DC] bg-[#FBF6E8] px-3 py-2 text-xs text-amber-950">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
            <span>{t('savedModal.stockNote')}</span>
          </div>

          <p className="text-xs text-stone-500">{t('savedModal.optionalHint')}</p>

          <div>
            <label
              htmlFor="saved-purchase-label"
              className="block text-xs font-semibold text-stone-700 mb-1"
            >
              {t('savedModal.labelField')}
            </label>
            <input
              id="saved-purchase-label"
              type="text"
              autoFocus
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={t('savedModal.labelPlaceholder')}
              className="w-full rounded-lg border border-[#E5E3DC] bg-white px-3 py-2 text-sm text-[#181816] placeholder:text-stone-400 focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600"
              data-testid="saved-label-input"
            />
          </div>

          <div>
            <label
              htmlFor="saved-purchase-customer-name"
              className="block text-xs font-semibold text-stone-700 mb-1"
            >
              {t('savedModal.customerName')}
            </label>
            <input
              id="saved-purchase-customer-name"
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder={t('savedModal.customerNamePlaceholder')}
              className="w-full rounded-lg border border-[#E5E3DC] bg-white px-3 py-2 text-sm text-[#181816] placeholder:text-stone-400 focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600"
              data-testid="saved-customer-name-input"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="saved-purchase-customer-email"
                className="block text-xs font-semibold text-stone-700 mb-1"
              >
                {t('savedModal.customerEmail')}
              </label>
              <input
                id="saved-purchase-customer-email"
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder={t('savedModal.customerEmailPlaceholder')}
                className="w-full rounded-lg border border-[#E5E3DC] bg-white px-3 py-2 text-sm text-[#181816] placeholder:text-stone-400 focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600"
                data-testid="saved-customer-email-input"
              />
            </div>

            <div>
              <label
                htmlFor="saved-purchase-customer-phone"
                className="block text-xs font-semibold text-stone-700 mb-1"
              >
                {t('savedModal.customerPhone')}
              </label>
              <input
                id="saved-purchase-customer-phone"
                type="tel"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder={t('savedModal.customerPhonePlaceholder')}
                className="w-full rounded-lg border border-[#E5E3DC] bg-white px-3 py-2 text-sm text-[#181816] placeholder:text-stone-400 focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600"
                data-testid="saved-customer-phone-input"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="saved-purchase-notes"
              className="block text-xs font-semibold text-stone-700 mb-1"
            >
              {t('savedModal.notes')}
            </label>
            <textarea
              id="saved-purchase-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t('savedModal.notesPlaceholder')}
              className="w-full resize-none rounded-lg border border-[#E5E3DC] bg-white px-3 py-2 text-sm text-[#181816] placeholder:text-stone-400 focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600"
              data-testid="saved-notes-input"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-[#E5E3DC] bg-white px-5 py-3.5">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg border border-[#E5E3DC] bg-white px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-[#F6F5F1]"
          >
            {t('savedModal.cancelBtn')}
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            data-testid="saved-purchase-submit-btn"
          >
            {saving
              ? t('common.saving')
              : mode === 'edit'
                ? t('savedModal.updateBtn')
                : t('savedModal.saveBtn')}
          </button>
        </div>
      </form>
    </div>
  );
}
