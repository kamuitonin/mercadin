/**
 * Parse a decimal currency string (e.g. "12,50", "1.234,56", "12.50") into integer cents.
 * Returns null if invalid or negative (unless allowNegative is true).
 */
export function parseBRLToCents(raw: string, allowNegative = false): number | null {
  const cleaned = raw.trim().replace(/R\$\s?/gi, '').replace(/\s+/g, '');
  if (!cleaned) return null;

  let normalized = cleaned;
  // Handle Brazilian thousands + decimal format: 1.234,56 -> 1234.56
  if (normalized.includes(',') && normalized.includes('.')) {
    if (normalized.lastIndexOf(',') > normalized.lastIndexOf('.')) {
      normalized = normalized.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = normalized.replace(/,/g, '');
    }
  } else if (normalized.includes(',')) {
    normalized = normalized.replace(',', '.');
  }

  const num = Number(normalized);
  if (!Number.isFinite(num)) return null;
  const cents = Math.round(num * 100);
  if (!allowNegative && cents < 0) return null;
  return cents;
}

/**
 * Format integer cents to an input-friendly string without symbol (e.g. 1250 -> "12,50").
 */
export function centsToInputValue(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',');
}

/**
 * Parse a decimal quantity (e.g. "0,350", "1.5", "2") into integer milli units.
 */
export function parseQtyToMilli(raw: string, allowNegative = false): number | null {
  const cleaned = raw.trim().replace(/\s+/g, '').replace(',', '.');
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  const milli = Math.round(num * 1000);
  if (!allowNegative && milli < 0) return null;
  return milli;
}

/**
 * Format milli units to an input-friendly string.
 */
export function milliToInputValue(milli: number, decimals = 3): string {
  const val = milli / 1000;
  if (Number.isInteger(val)) return String(val);
  return val.toFixed(decimals).replace(/\.?0+$/, '').replace('.', ',');
}

/**
 * Parse a percentage string (e.g. "13", "8,25", "8.25%", "5.5") into integer basis points (0..10000).
 * Returns null if invalid or out of range.
 */
export function parseTaxPercentToBps(raw: string): number | null {
  const cleaned = raw.trim().replace(/%/g, '').replace(/\s+/g, '').replace(',', '.');
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  const bps = Math.round(num * 100);
  if (bps < 0 || bps > 10000) return null;
  return bps;
}

/**
 * Format integer basis points (e.g. 1300 -> "13", 825 -> "8,25") for tax rate inputs.
 */
export function bpsToTaxInputValue(bps: number): string {
  const val = bps / 100;
  if (Number.isInteger(val)) return String(val);
  return val.toFixed(2).replace(/\.?0+$/, '').replace('.', ',');
}

/**
 * Format ISO timestamp to locale-aware short date/time.
 */
export function formatDateTimeBR(iso: string, locale = 'pt-BR'): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return new Intl.DateTimeFormat(locale, {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return iso;
  }
}

export function formatTimeBR(iso: string, locale = 'pt-BR'): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return iso;
  }
}
