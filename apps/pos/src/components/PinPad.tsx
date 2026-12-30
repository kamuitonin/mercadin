import { useEffect } from 'react';
import { Delete } from 'lucide-react';

export interface PinPadProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: (pin: string) => void;
  minLength?: number;
  maxLength?: number;
  disabled?: boolean;
  error?: string | null;
  submitLabel?: string;
  clearLabel?: string;
  backspaceLabel?: string;
  pinLabel?: string;
  digitsHint?: string;
  showSubmit?: boolean;
  autoSubmit?: boolean;
}

const KEY_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
] as const;

export function PinPad({
  value,
  onChange,
  onSubmit,
  minLength = 4,
  maxLength = 6,
  disabled = false,
  error = null,
  submitLabel = 'Confirm',
  clearLabel = 'Clear',
  backspaceLabel = 'Delete',
  pinLabel,
  digitsHint,
  showSubmit = true,
  autoSubmit = false,
}: PinPadProps) {
  const canSubmit = !disabled && value.length >= minLength && value.length <= maxLength;

  const appendDigit = (digit: string) => {
    if (disabled || value.length >= maxLength) return;
    const next = value + digit;
    onChange(next);
    if (autoSubmit && onSubmit && next.length === maxLength) {
      onSubmit(next);
    }
  };

  const handleBackspace = () => {
    if (disabled || value.length === 0) return;
    onChange(value.slice(0, -1));
  };

  const handleClear = () => {
    if (disabled || value.length === 0) return;
    onChange('');
  };

  useEffect(() => {
    if (disabled) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        if (value.length < maxLength) {
          const next = value + e.key;
          onChange(next);
          if (autoSubmit && onSubmit && next.length === maxLength) {
            onSubmit(next);
          }
        }
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        if (value.length > 0) {
          onChange(value.slice(0, -1));
        }
      } else if (e.key === 'Delete') {
        e.preventDefault();
        onChange('');
      } else if (e.key === 'Enter' && onSubmit && value.length >= minLength) {
        e.preventDefault();
        onSubmit(value);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [value, onChange, onSubmit, minLength, maxLength, disabled, autoSubmit]);

  const dots = Array.from({ length: maxLength }, (_, idx) => idx < value.length);

  return (
    <div className="w-full select-none">
      {/* Masked dot display */}
      <div className="pb-4 border-b border-dashed border-stone-300">
        {(pinLabel || digitsHint) && (
          <div className="flex items-center justify-between mb-3">
            {pinLabel ? (
              <span className="text-xs font-medium uppercase tracking-wider text-stone-500">
                {pinLabel}
              </span>
            ) : (
              <span />
            )}
            {digitsHint && (
              <span className="text-xs font-mono tabular-nums text-stone-400">
                {digitsHint}
              </span>
            )}
          </div>
        )}
        <div
          className={`flex items-center justify-center gap-3 h-12 rounded-md border px-4 transition-colors ${
            error
              ? 'border-rose-300 bg-rose-50/60'
              : 'border-stone-200 bg-paper'
          }`}
          role="status"
          aria-label={`${value.length} / ${maxLength}`}
        >
          {dots.map((filled, idx) => (
            <span
              key={idx}
              className={`h-3 w-3 rounded-full transition-colors ${
                filled
                  ? error
                    ? 'bg-rose-600'
                    : 'bg-charcoal'
                  : idx < minLength
                    ? 'border border-stone-400 bg-white'
                    : 'border border-dashed border-stone-300 bg-transparent'
              }`}
            />
          ))}
        </div>
        {error && (
          <p className="mt-2 text-xs text-rose-700 font-medium text-center">{error}</p>
        )}
      </div>

      {/* Tactile keypad grid */}
      <div className="mt-4 grid grid-cols-3 gap-2">
        {KEY_ROWS.flat().map((digit) => (
          <button
            key={digit}
            type="button"
            disabled={disabled || value.length >= maxLength}
            onClick={() => appendDigit(digit)}
            className="h-14 rounded-lg border border-stone-200 bg-white text-xl font-mono font-semibold tabular-nums text-charcoal hover:bg-stone-50 hover:border-stone-300 active:bg-stone-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {digit}
          </button>
        ))}

        <button
          type="button"
          disabled={disabled || value.length === 0}
          onClick={handleClear}
          className="h-14 rounded-lg border border-stone-200 bg-paper text-xs font-semibold uppercase tracking-wide text-stone-600 hover:bg-stone-200/70 hover:text-charcoal active:bg-stone-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          {clearLabel}
        </button>

        <button
          type="button"
          disabled={disabled || value.length >= maxLength}
          onClick={() => appendDigit('0')}
          className="h-14 rounded-lg border border-stone-200 bg-white text-xl font-mono font-semibold tabular-nums text-charcoal hover:bg-stone-50 hover:border-stone-300 active:bg-stone-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          0
        </button>

        <button
          type="button"
          disabled={disabled || value.length === 0}
          onClick={handleBackspace}
          aria-label={backspaceLabel}
          className="h-14 rounded-lg border border-stone-200 bg-paper text-stone-600 flex items-center justify-center hover:bg-stone-200/70 hover:text-charcoal active:bg-stone-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          <Delete className="w-5 h-5" />
        </button>
      </div>

      {showSubmit && onSubmit && (
        <button
          type="button"
          disabled={!canSubmit}
          onClick={() => onSubmit(value)}
          className="mt-4 w-full h-11 rounded-lg bg-brand-600 text-white text-sm font-semibold hover:bg-brand-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          {submitLabel}
        </button>
      )}
    </div>
  );
}
