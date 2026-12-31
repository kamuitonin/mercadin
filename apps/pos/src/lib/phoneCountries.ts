export interface PhoneCountryOption {
  code: string;
  iso: string;
  labelPt: string;
  labelEn: string;
  placeholder: string;
}

export const PHONE_COUNTRY_OPTIONS: PhoneCountryOption[] = [
  { code: '55', iso: 'BR', labelPt: 'Brasil', labelEn: 'Brazil', placeholder: '(11) 99999-9999' },
  { code: '1', iso: 'CA/US', labelPt: 'Canadá / EUA', labelEn: 'Canada / US', placeholder: '(416) 555-0199' },
  { code: '351', iso: 'PT', labelPt: 'Portugal', labelEn: 'Portugal', placeholder: '912 345 678' },
  { code: '44', iso: 'GB', labelPt: 'Reino Unido', labelEn: 'United Kingdom', placeholder: '7700 900077' },
  { code: '54', iso: 'AR', labelPt: 'Argentina', labelEn: 'Argentina', placeholder: '11 2345-6789' },
  { code: '595', iso: 'PY', labelPt: 'Paraguai', labelEn: 'Paraguay', placeholder: '981 123456' },
  { code: '598', iso: 'UY', labelPt: 'Uruguai', labelEn: 'Uruguay', placeholder: '99 123 456' },
  { code: '56', iso: 'CL', labelPt: 'Chile', labelEn: 'Chile', placeholder: '9 1234 5678' },
  { code: '57', iso: 'CO', labelPt: 'Colômbia', labelEn: 'Colombia', placeholder: '300 1234567' },
  { code: '52', iso: 'MX', labelPt: 'México', labelEn: 'Mexico', placeholder: '55 1234 5678' },
  { code: '34', iso: 'ES', labelPt: 'Espanha', labelEn: 'Spain', placeholder: '612 34 56 78' },
  { code: '33', iso: 'FR', labelPt: 'França', labelEn: 'France', placeholder: '6 12 34 56 78' },
  { code: '49', iso: 'DE', labelPt: 'Alemanha', labelEn: 'Germany', placeholder: '151 23456789' },
  { code: '39', iso: 'IT', labelPt: 'Itália', labelEn: 'Italy', placeholder: '312 345 6789' },
  { code: '81', iso: 'JP', labelPt: 'Japão', labelEn: 'Japan', placeholder: '90-1234-5678' },
  { code: '61', iso: 'AU', labelPt: 'Austrália', labelEn: 'Australia', placeholder: '412 345 678' },
];

const SORTED_BY_CODE_DESC = [...PHONE_COUNTRY_OPTIONS].sort(
  (a, b) => b.code.length - a.code.length,
);

/**
 * Returns country options with `defaultCode` placed FIRST.
 * If `defaultCode` is a custom code not in the preset list, synthesizes a top entry `+{defaultCode}`.
 */
export function getOrderedPhoneCountries(defaultCode: string): PhoneCountryOption[] {
  const clean = (defaultCode ?? '').replace(/\D/g, '');
  if (!clean) return PHONE_COUNTRY_OPTIONS;

  const existing = PHONE_COUNTRY_OPTIONS.find((opt) => opt.code === clean);
  if (existing) {
    return [existing, ...PHONE_COUNTRY_OPTIONS.filter((opt) => opt.code !== clean)];
  }

  return [
    {
      code: clean,
      iso: 'INT',
      labelPt: `+${clean}`,
      labelEn: `+${clean}`,
      placeholder: '000 000 0000',
    },
    ...PHONE_COUNTRY_OPTIONS,
  ];
}

/**
 * Splits a stored phone string into `{ countryCode, localNumber }`.
 * Recognizes explicit `+<cc>` prefixes (longest known code first), otherwise falls back to `defaultCode`.
 */
export function splitPhoneWithCountryCode(
  rawPhone: string,
  defaultCode: string,
): { countryCode: string; localNumber: string } {
  const trimmed = (rawPhone ?? '').trim();
  const cleanDefault = (defaultCode ?? '').replace(/\D/g, '');

  if (!trimmed) {
    return { countryCode: cleanDefault, localNumber: '' };
  }

  if (trimmed.startsWith('+')) {
    const afterPlus = trimmed.slice(1).trimStart();
    for (const option of SORTED_BY_CODE_DESC) {
      if (afterPlus.startsWith(option.code)) {
        const rest = afterPlus.slice(option.code.length);
        // Ensure we match either a separator or enough remaining subscriber digits
        if (rest.length === 0 || /^[\s\-()]/.test(rest) || rest.replace(/\D/g, '').length >= 6) {
          return {
            countryCode: option.code,
            localNumber: rest.replace(/^[\s\-]+/, '').trim(),
          };
        }
      }
    }
    // Check if the store's custom defaultCode matches the explicit prefix
    if (cleanDefault && afterPlus.startsWith(cleanDefault)) {
      const rest = afterPlus.slice(cleanDefault.length);
      if (/^[\s\-()]/.test(rest) || rest.replace(/\D/g, '').length >= 6) {
        return {
          countryCode: cleanDefault,
          localNumber: rest.replace(/^[\s\-]+/, '').trim(),
        };
      }
    }
    // Unknown country code: keep full string in custom mode ('')
    return { countryCode: '', localNumber: trimmed };
  }

  return { countryCode: cleanDefault, localNumber: trimmed };
}

/**
 * Composes a display/storage phone string from country code and local number.
 * - If `localNumber` starts with '+', preserves it verbatim.
 * - If both `countryCode` and `localNumber` are present, returns `+{countryCode} {localNumber}`.
 */
export function composePhoneWithCountryCode(
  countryCode: string,
  localNumber: string,
): string {
  const trimmedLocal = (localNumber ?? '').trim();
  if (!trimmedLocal) return '';
  if (trimmedLocal.startsWith('+')) return trimmedLocal;

  const cleanCode = (countryCode ?? '').replace(/\D/g, '');
  if (!cleanCode) return trimmedLocal;
  return `+${cleanCode} ${trimmedLocal}`;
}
