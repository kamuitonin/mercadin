import type { ProductUnit } from './types.js';

function divideAndRoundHalfUpBigInt(numerator: bigint, denominator: bigint): number {
  const isNegative = (numerator < 0n) !== (denominator < 0n);
  const absNum = numerator < 0n ? -numerator : numerator;
  const absDen = denominator < 0n ? -denominator : denominator;
  const quotient = absNum / absDen;
  const remainder = absNum % absDen;
  const roundedAbs = remainder * 2n >= absDen ? quotient + 1n : quotient;
  const signed = isNegative ? -roundedAbs : roundedAbs;
  const result = Number(signed);
  if (!Number.isSafeInteger(result)) {
    throw new Error('Calculation result exceeds safe integer range');
  }
  return result === 0 ? 0 : result;
}

/**
 * Calculates the line total in integer cents from a milli-quantity and unit price in cents.
 * Uses standard half-up rounding to integer cents.
 */
export function calculateLineTotalCents(qtyMilli: number, unitPriceCents: number): number {
  if (!Number.isFinite(qtyMilli) || !Number.isFinite(unitPriceCents)) {
    throw new Error('qtyMilli and unitPriceCents must be finite numbers');
  }
  const product = qtyMilli * unitPriceCents;
  if (Math.abs(product) <= Number.MAX_SAFE_INTEGER) {
    const result = Math.round(product / 1000);
    if (!Number.isSafeInteger(result)) {
      throw new Error('Line total exceeds safe integer range');
    }
    return result === 0 ? 0 : result;
  }
  if (!Number.isSafeInteger(qtyMilli) || !Number.isSafeInteger(unitPriceCents)) {
    throw new Error('Line total calculation overflows safe integer precision');
  }
  return divideAndRoundHalfUpBigInt(BigInt(qtyMilli) * BigInt(unitPriceCents), 1000n);
}

/**
 * Calculates the line tax in integer cents from a pre-tax subtotal in cents and a basis-point rate
 * (1% = 100 bps, 13% = 1300 bps, 8.25% = 825 bps).
 * Uses standard half-up rounding to integer cents.
 */
export function calculateLineTaxCents(
  lineSubtotalCents: number,
  isTaxable: boolean,
  taxRateBps: number,
): number {
  if (!isTaxable || taxRateBps <= 0 || lineSubtotalCents <= 0) {
    return 0;
  }
  if (!Number.isFinite(lineSubtotalCents) || !Number.isFinite(taxRateBps)) {
    throw new Error('lineSubtotalCents and taxRateBps must be finite numbers');
  }
  const product = lineSubtotalCents * taxRateBps;
  if (Math.abs(product) <= Number.MAX_SAFE_INTEGER) {
    const result = Math.round(product / 10000);
    if (!Number.isSafeInteger(result)) {
      throw new Error('Line tax exceeds safe integer range');
    }
    return result === 0 ? 0 : result;
  }
  if (!Number.isSafeInteger(lineSubtotalCents) || !Number.isSafeInteger(taxRateBps)) {
    throw new Error('Line tax calculation overflows safe integer precision');
  }
  return divideAndRoundHalfUpBigInt(BigInt(lineSubtotalCents) * BigInt(taxRateBps), 10000n);
}

/**
 * Formats an integer basis-point tax rate as a percentage string (e.g. 1300 -> "13%", 825 -> "8,25%").
 */
export function formatTaxRateBps(taxRateBps: number, locale = 'pt-BR'): string {
  const percent = taxRateBps / 100;
  if (Number.isInteger(percent)) {
    return `${percent}%`;
  }
  const formatted = percent.toLocaleString(locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return `${formatted}%`;
}

/**
 * Calculates the weighted average unit cost in integer cents after a stock entry.
 * If current stock is zero or negative, resets cost to the incoming unit cost.
 */
export function calculateWeightedAverageCostCents(
  currentStockMilli: number,
  currentCostCents: number,
  incomingQtyMilli: number,
  incomingUnitCostCents: number,
): number {
  if (
    !Number.isFinite(currentStockMilli) ||
    !Number.isFinite(currentCostCents) ||
    !Number.isFinite(incomingQtyMilli) ||
    !Number.isFinite(incomingUnitCostCents)
  ) {
    throw new Error('Weighted average cost inputs must be finite numbers');
  }
  if (incomingQtyMilli <= 0) {
    throw new Error('incomingQtyMilli must be greater than zero');
  }
  if (currentStockMilli > 0) {
    const term1 = currentStockMilli * currentCostCents;
    const term2 = incomingQtyMilli * incomingUnitCostCents;
    const numerator = term1 + term2;
    const denominator = currentStockMilli + incomingQtyMilli;
    if (
      Number.isSafeInteger(term1) &&
      Number.isSafeInteger(term2) &&
      Number.isSafeInteger(numerator) &&
      Number.isSafeInteger(denominator)
    ) {
      const result = Math.round(numerator / denominator);
      if (!Number.isSafeInteger(result)) {
        throw new Error('Weighted average cost exceeds safe integer range');
      }
      return result === 0 ? 0 : result;
    }
    if (
      !Number.isSafeInteger(currentStockMilli) ||
      !Number.isSafeInteger(currentCostCents) ||
      !Number.isSafeInteger(incomingQtyMilli) ||
      !Number.isSafeInteger(incomingUnitCostCents)
    ) {
      throw new Error('Weighted average cost calculation overflows safe integer precision');
    }
    return divideAndRoundHalfUpBigInt(
      BigInt(currentStockMilli) * BigInt(currentCostCents) +
        BigInt(incomingQtyMilli) * BigInt(incomingUnitCostCents),
      BigInt(currentStockMilli) + BigInt(incomingQtyMilli),
    );
  }
  const rounded = Math.round(incomingUnitCostCents);
  if (!Number.isSafeInteger(rounded)) {
    throw new Error('incomingUnitCostCents exceeds safe integer range');
  }
  return rounded === 0 ? 0 : rounded;
}

/**
 * Converts a package count and units per package into milli-units (x1000).
 * Example: convertPackageToMilli(2, 12) => 24000
 */
export function convertPackageToMilli(packageCount: number, unitsPerPackage: number): number {
  if (!Number.isFinite(packageCount) || !Number.isFinite(unitsPerPackage)) {
    throw new Error('packageCount and unitsPerPackage must be finite numbers');
  }
  const product = packageCount * unitsPerPackage;
  if (!Number.isFinite(product) || Math.abs(product) > Number.MAX_SAFE_INTEGER / 1000) {
    throw new Error('Package conversion exceeds safe integer range');
  }
  const result = Math.round(product * 1000);
  if (!Number.isSafeInteger(result)) {
    throw new Error('Package conversion exceeds safe integer range');
  }
  return result === 0 ? 0 : result;
}

const currencyFormatterCache = new Map<string, Intl.NumberFormat>();

function getCurrencyFormatter(currency: string, locale: string): Intl.NumberFormat {
  const key = `${locale}::${currency}`;
  const cached = currencyFormatterCache.get(key);
  if (cached) return cached;
  const formatter = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  currencyFormatterCache.set(key, formatter);
  return formatter;
}

const numberFormatterCache = new Map<string, Intl.NumberFormat>();

function getNumberFormatter(locale: string): Intl.NumberFormat {
  const cached = numberFormatterCache.get(locale);
  if (cached) return cached;
  const formatter = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  numberFormatterCache.set(locale, formatter);
  return formatter;
}

/**
 * Formats an integer amount in cents using Intl.NumberFormat with the given currency and locale.
 * When `symbol` is a non-empty string, overrides the default currency symbol with `${symbol} ${number}`.
 * Falls back safely to "R$ 0,00" / "<CODE> <amount>" if an invalid locale or currency code is supplied.
 */
export function formatCents(
  cents: number,
  options?: { currency?: string; locale?: string; symbol?: string | null },
): string {
  const currency = options?.currency?.trim() || 'BRL';
  const locale = options?.locale?.trim() || 'pt-BR';
  const symbol = typeof options?.symbol === 'string' ? options.symbol.trim() : '';
  const value = cents / 100;

  if (symbol.length > 0) {
    const isNegative = cents < 0;
    const absValue = Math.abs(cents) / 100;
    let formattedNumber: string;
    try {
      formattedNumber = getNumberFormatter(locale).format(absValue).replace(/\u00A0/g, ' ');
    } catch {
      formattedNumber = absValue.toFixed(2);
    }
    return `${isNegative ? '-' : ''}${symbol} ${formattedNumber}`;
  }

  try {
    return getCurrencyFormatter(currency, locale).format(value).replace(/\u00A0/g, ' ');
  } catch {
    try {
      return getCurrencyFormatter('BRL', 'pt-BR').format(value).replace(/\u00A0/g, ' ');
    } catch {
      return `${currency} ${value.toFixed(2)}`;
    }
  }
}

/**
 * Formats an integer amount in cents as a pt-BR BRL currency string (e.g. "R$ 12,50").
 */
export function formatCentsBRL(cents: number): string {
  return formatCents(cents, { currency: 'BRL', locale: 'pt-BR' });
}

/**
 * Formats a milli-quantity according to the product unit.
 * - 'kg': 3 decimal places with pt-BR comma, e.g. "0,350 kg"
 * - 'un': integer if exact, otherwise up to 3 decimals trimmed, e.g. "2 un" or "1,5 un"
 */
export function formatQtyMilli(qtyMilli: number, unit: ProductUnit): string {
  if (unit === 'kg') {
    const formatted = (qtyMilli / 1000).toLocaleString('pt-BR', {
      minimumFractionDigits: 3,
      maximumFractionDigits: 3,
    });
    return `${formatted} kg`;
  }
  const isWhole = qtyMilli % 1000 === 0;
  const formatted = (qtyMilli / 1000).toLocaleString('pt-BR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: isWhole ? 0 : 3,
  });
  return `${formatted} un`;
}

let lastUuidTimestamp = -1;
let uuidSequence = 0;

function getRandomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
    return bytes;
  }
  for (let i = 0; i < length; i++) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

const HEX_TABLE: string[] = Array.from({ length: 256 }, (_, i) =>
  i.toString(16).padStart(2, '0'),
);

export const CURRENCY_COUNTRY_CODES: Record<string, string> = {
  BRL: '55',
  CAD: '1',
  USD: '1',
  EUR: '351',
  GBP: '44',
  ARS: '54',
  PYG: '595',
};

/**
 * Infers the default phone country calling code (digits only) from the store's currency code,
 * or returns the cleaned explicit override when provided.
 */
export function inferDefaultPhoneCountryCode(
  currencyCode: string,
  override?: string | null,
): string {
  const cleanedOverride = (override ?? '').replace(/\D/g, '');
  if (cleanedOverride.length > 0) {
    return cleanedOverride;
  }
  const normalizedCurrency = (currencyCode ?? '').trim().toUpperCase();
  return CURRENCY_COUNTRY_CODES[normalizedCurrency] ?? '';
}

/**
 * Normalizes a phone string by stripping all non-digit characters.
 */
export function normalizePhone(raw: string): string {
  return raw.replace(/\D/g, '');
}

/**
 * Normalizes a phone string to E.164 digits (without leading '+').
 * - If the raw input starts with '+', strips non-digits verbatim (explicit country code).
 * - Otherwise prepends `defaultCountryCode` when the digits appear to be a local number.
 */
export function normalizePhoneE164(
  raw: string,
  defaultCountryCode?: string | null,
): string {
  const trimmed = (raw ?? '').trim();
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';

  // Explicit international format with '+' already includes country code
  if (trimmed.startsWith('+')) {
    return digits;
  }

  const cc = (defaultCountryCode ?? '').replace(/\D/g, '');
  if (!cc) return digits;

  if (cc === '55') {
    // Brazil: local numbers have 10 or 11 digits (note: area code 55 exists!)
    if (digits.startsWith('55') && digits.length >= 12) return digits;
    if (digits.length === 10 || digits.length === 11) return `55${digits}`;
    return digits;
  }

  if (cc === '1') {
    // US / Canada: local numbers have 10 digits
    if (digits.startsWith('1') && digits.length === 11) return digits;
    if (digits.length === 10) return `1${digits}`;
    return digits;
  }

  // Other country codes: if already prefixed with enough subscriber digits, keep as-is
  if (digits.startsWith(cc) && digits.length >= cc.length + 8) {
    return digits;
  }

  if (digits.length >= 6 && digits.length <= 10) {
    return `${cc}${digits}`;
  }

  return digits;
}

/**
 * Generates a RFC 9562 compliant UUIDv7 string with monotonic sub-millisecond ordering.
 */
export function generateUuidV7(): string {
  let now = Date.now();

  if (now === lastUuidTimestamp) {
    uuidSequence = (uuidSequence + 1) & 0x0fff;
    if (uuidSequence === 0) {
      // Wait for next millisecond when 12-bit sequence overflows (4096 IDs/ms)
      while (now <= lastUuidTimestamp) {
        now = Date.now();
      }
      lastUuidTimestamp = now;
    }
  } else if (now > lastUuidTimestamp) {
    lastUuidTimestamp = now;
    const seed = getRandomBytes(1);
    uuidSequence = seed[0] & 0x3f;
  } else {
    // Clock moved backwards: preserve monotonicity by keeping last timestamp and incrementing sequence
    now = lastUuidTimestamp;
    uuidSequence = (uuidSequence + 1) & 0x0fff;
    if (uuidSequence === 0) {
      lastUuidTimestamp += 1;
      now = lastUuidTimestamp;
    }
  }

  const bytes = getRandomBytes(16);

  // 48-bit big-endian Unix epoch timestamp in milliseconds
  bytes[0] = Math.floor(now / 0x10000000000) & 0xff;
  bytes[1] = Math.floor(now / 0x100000000) & 0xff;
  bytes[2] = Math.floor(now / 0x1000000) & 0xff;
  bytes[3] = Math.floor(now / 0x10000) & 0xff;
  bytes[4] = Math.floor(now / 0x100) & 0xff;
  bytes[5] = now & 0xff;

  // Version 7 (0b0111) + high 4 bits of monotonic 12-bit sequence (rand_a)
  bytes[6] = 0x70 | ((uuidSequence >> 8) & 0x0f);
  bytes[7] = uuidSequence & 0xff;

  // Variant RFC 4122/9562 (0b10xx)
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  return (
    HEX_TABLE[bytes[0]] +
    HEX_TABLE[bytes[1]] +
    HEX_TABLE[bytes[2]] +
    HEX_TABLE[bytes[3]] +
    '-' +
    HEX_TABLE[bytes[4]] +
    HEX_TABLE[bytes[5]] +
    '-' +
    HEX_TABLE[bytes[6]] +
    HEX_TABLE[bytes[7]] +
    '-' +
    HEX_TABLE[bytes[8]] +
    HEX_TABLE[bytes[9]] +
    '-' +
    HEX_TABLE[bytes[10]] +
    HEX_TABLE[bytes[11]] +
    HEX_TABLE[bytes[12]] +
    HEX_TABLE[bytes[13]] +
    HEX_TABLE[bytes[14]] +
    HEX_TABLE[bytes[15]]
  );
}
