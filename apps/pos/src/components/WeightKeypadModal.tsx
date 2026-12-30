import { useState, useEffect } from 'react';
import {
  calculateLineTotalCents,
  formatQtyMilli,
  type Product,
} from '@mercadin/core';
import { Delete, Scale, X } from 'lucide-react';
import { useStoreSettings } from '../lib/settings';

interface WeightKeypadModalProps {
  product: Product;
  initialQtyMilli?: number;
  onConfirm: (qtyMilli: number) => void;
  onClose: () => void;
}

export function WeightKeypadModal({
  product,
  initialQtyMilli,
  onConfirm,
  onClose,
}: WeightKeypadModalProps) {
  const { formatMoney, t } = useStoreSettings();
  const [mode, setMode] = useState<'g' | 'kg'>('g');
  const [input, setInput] = useState<string>(() => {
    if (!initialQtyMilli || initialQtyMilli <= 0) return '';
    return String(initialQtyMilli);
  });

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const computeQtyMilli = (): number => {
    if (!input) return 0;
    const normalized = input.replace(',', '.');
    const val = Number(normalized);
    if (!Number.isFinite(val) || val <= 0) return 0;
    return mode === 'g' ? Math.round(val) : Math.round(val * 1000);
  };

  const qtyMilli = computeQtyMilli();
  const previewTotal = calculateLineTotalCents(qtyMilli, product.priceCents);

  const appendKey = (key: string) => {
    if (key === ',' && (mode === 'g' || input.includes(','))) return;
    if (input.length >= 7) return;
    setInput((prev) => prev + key);
  };

  const handleModeSwitch = (nextMode: 'g' | 'kg') => {
    if (nextMode === mode) return;
    const currentMilli = computeQtyMilli();
    setMode(nextMode);
    if (currentMilli <= 0) {
      setInput('');
      return;
    }
    if (nextMode === 'g') {
      setInput(String(currentMilli));
    } else {
      setInput((currentMilli / 1000).toFixed(3).replace(/\.?0+$/, '').replace('.', ','));
    }
  };

  const handlePreset = (grams: number) => {
    if (mode === 'g') {
      setInput(String(grams));
    } else {
      setInput((grams / 1000).toFixed(3).replace(/\.?0+$/, '').replace('.', ','));
    }
  };

  const keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3', mode === 'kg' ? ',' : '00', '0'];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#161614]/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={product.name}
      data-testid="weight-keypad-modal"
    >
      <div className="w-full max-w-md rounded-lg bg-white shadow-xl overflow-hidden border border-[#E5E3DC]">
        <div className="flex items-center justify-between border-b border-[#E5E3DC] bg-white px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-stone-100 text-stone-700">
              <Scale className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#181816]">{product.name}</h2>
              <p className="text-sm text-stone-500 font-mono tabular-nums">
                {formatMoney(product.priceCents)} / kg
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
            aria-label={t('common.close')}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Unit mode toggle */}
          <div className="grid grid-cols-2 gap-2 rounded-lg bg-stone-100 p-1">
            <button
              type="button"
              onClick={() => handleModeSwitch('g')}
              className={`rounded-lg py-2 text-sm font-semibold transition ${
                mode === 'g' ? 'bg-white text-[#181816] ' : 'text-stone-600'
              }`}
              data-testid="weight-mode-g"
            >
              {t('weight.grams')}
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch('kg')}
              className={`rounded-lg py-2 text-sm font-semibold transition ${
                mode === 'kg' ? 'bg-white text-[#181816] ' : 'text-stone-600'
              }`}
              data-testid="weight-mode-kg"
            >
              {t('weight.kilograms')}
            </button>
          </div>

          {/* Display */}
          <div className="rounded-lg border border-[#E5E3DC] bg-[#F6F5F1] px-4 py-3">
            <div className="flex items-baseline justify-between gap-3">
              <div className="text-3xl font-bold tracking-tight text-[#181816] font-mono tabular-nums" data-testid="weight-display">
                {input || '0'}{' '}
                <span className="text-lg font-medium text-stone-500">{mode}</span>
              </div>
              <div className="text-right">
                <div className="text-xs font-medium uppercase tracking-wide text-stone-500">
                  {t('weight.subtotal')}
                </div>
                <div className="text-2xl font-bold text-brand-700 font-mono tabular-nums" data-testid="weight-subtotal">
                  {formatMoney(previewTotal)}
                </div>
              </div>
            </div>
            <div className="mt-1 text-xs text-stone-500">
              {t('weight.equivalent')}{' '}
              <span className="font-semibold text-stone-700">{formatQtyMilli(qtyMilli, 'kg')}</span>
            </div>
          </div>

          {/* Quick presets */}
          <div className="grid grid-cols-4 gap-2">
            {[250, 350, 500, 1000].map((grams) => (
              <button
                key={grams}
                type="button"
                onClick={() => handlePreset(grams)}
                className="rounded-lg border border-[#E5E3DC] bg-white py-2 text-xs font-semibold text-stone-700 hover:border-brand-400 hover:bg-[#F6F5F1] active:scale-[0.98]"
              >
                {grams === 1000 ? '1 kg' : `${grams} g`}
              </button>
            ))}
          </div>

          {/* Numeric keypad */}
          <div className="grid grid-cols-3 gap-2">
            {keys.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => appendKey(key)}
                className="h-14 rounded-lg border border-[#E5E3DC] bg-white text-xl font-semibold text-[#181816]  hover:bg-[#F6F5F1] active:bg-stone-100 active:scale-[0.98]"
                data-testid={`keypad-${key}`}
              >
                {key}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setInput((prev) => prev.slice(0, -1))}
              className="flex h-14 items-center justify-center rounded-lg border border-[#E5E3DC] bg-[#F6F5F1] text-stone-700 hover:bg-stone-100 active:scale-[0.98]"
              aria-label="Backspace"
              data-testid="keypad-backspace"
            >
              <Delete className="h-6 w-6" />
            </button>
          </div>

          {/* Actions */}
          <div className="flex gap-3 pt-1">
            <button
              type="button"
              onClick={() => setInput('')}
              className="rounded-lg border border-stone-300 px-4 py-3 text-sm font-semibold text-stone-700 hover:bg-[#F6F5F1]"
            >
              {t('common.clear')}
            </button>
            <button
              type="button"
              disabled={qtyMilli <= 0}
              onClick={() => onConfirm(qtyMilli)}
              className="flex-1 rounded-lg bg-brand-600 px-4 py-3 text-base font-bold text-white  hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
              data-testid="weight-confirm-btn"
            >
              {t('weight.addBtn', { qty: qtyMilli > 0 ? formatQtyMilli(qtyMilli, 'kg') : '' })}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
