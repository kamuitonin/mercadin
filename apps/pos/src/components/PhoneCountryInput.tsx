import { useMemo, type KeyboardEvent } from 'react';
import {
  getOrderedPhoneCountries,
  splitPhoneWithCountryCode,
} from '../lib/phoneCountries';
import { useStoreSettings } from '../lib/settings';

export interface PhoneCountryInputProps {
  countryCode: string;
  onCountryCodeChange: (code: string) => void;
  localNumber: string;
  onLocalNumberChange: (value: string) => void;
  defaultCountryCode: string;
  language?: 'pt' | 'en';
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  inputTestId?: string;
  selectTestId?: string;
  size?: 'sm' | 'md';
  className?: string;
}

export function PhoneCountryInput({
  countryCode,
  onCountryCodeChange,
  localNumber,
  onLocalNumberChange,
  defaultCountryCode,
  language,
  disabled,
  required,
  placeholder,
  autoFocus,
  onKeyDown,
  inputTestId,
  selectTestId,
  size = 'md',
  className = '',
}: PhoneCountryInputProps) {
  const { language: ctxLanguage, t } = useStoreSettings();
  const lang = language ?? ctxLanguage;

  const options = useMemo(
    () => getOrderedPhoneCountries(defaultCountryCode),
    [defaultCountryCode],
  );

  const selectedOption = useMemo(
    () => options.find((opt) => opt.code === countryCode),
    [options, countryCode],
  );

  const effectivePlaceholder =
    placeholder ??
    (countryCode === ''
      ? '+XX 000 000 0000'
      : (selectedOption?.placeholder ?? '000 000 0000'));

  const handleLocalChange = (raw: string) => {
    // If user pastes/types a full international number starting with '+', parse automatically
    if (raw.trimStart().startsWith('+') && /^[\s]*\+\d+[\s\-()]/.test(raw)) {
      const parsed = splitPhoneWithCountryCode(raw, defaultCountryCode);
      if (parsed.countryCode) {
        onCountryCodeChange(parsed.countryCode);
        onLocalNumberChange(parsed.localNumber);
        return;
      }
      onCountryCodeChange('');
      onLocalNumberChange(raw);
      return;
    }
    onLocalNumberChange(raw);
  };

  const isSm = size === 'sm';
  const selectPadding = isSm ? 'py-1.5 pl-2 pr-1 text-xs' : 'py-2 pl-2.5 pr-1 text-sm';
  const inputPadding = isSm ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-sm';

  return (
    <div className={`flex items-stretch gap-1.5 ${className}`}>
      <select
        value={countryCode}
        onChange={(e) => onCountryCodeChange(e.target.value)}
        disabled={disabled}
        aria-label={t('loyalty.admin.countryCodeLabel')}
        data-testid={selectTestId}
        className={`shrink-0 rounded-lg border border-stone-300 bg-[#F6F5F1] font-mono text-[#181816] focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-200 disabled:opacity-50 ${selectPadding}`}
      >
        {options.map((opt) => {
          const label = lang === 'en' ? opt.labelEn : opt.labelPt;
          const shortCode = opt.iso === 'INT' ? `+${opt.code}` : `${opt.iso} +${opt.code}`;
          return (
            <option key={opt.code} value={opt.code} title={label}>
              {shortCode}
            </option>
          );
        })}
        <option value="">{t('loyalty.phone.otherCountry')}</option>
      </select>
      <input
        type="tel"
        required={required}
        disabled={disabled}
        autoFocus={autoFocus}
        value={localNumber}
        onChange={(e) => handleLocalChange(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={effectivePlaceholder}
        data-testid={inputTestId}
        className={`min-w-0 flex-1 rounded-lg border border-stone-300 bg-white font-mono text-[#181816] placeholder:text-stone-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 disabled:opacity-50 ${inputPadding}`}
      />
    </div>
  );
}
