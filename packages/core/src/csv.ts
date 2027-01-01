import type { ProductUnit } from './types.js';

export type CsvPreset = 'shopify' | 'mercadin' | 'generic';

export type CsvCanonicalField =
  | 'name'
  | 'sku'
  | 'ean'
  | 'price'
  | 'cost'
  | 'stock'
  | 'unit'
  | 'minStock'
  | 'isFavorite'
  | 'imageUrl';

export interface CsvColumnMapping {
  name?: string | null;
  sku?: string | null;
  ean?: string | null;
  price?: string | null;
  cost?: string | null;
  stock?: string | null;
  unit?: string | null;
  minStock?: string | null;
  isFavorite?: string | null;
  imageUrl?: string | null;
}

export interface ParsedCsv {
  delimiter: ',' | ';';
  headers: string[];
  rows: Record<string, string>[];
}

export interface ExistingProductRef {
  id: string;
  name: string;
  sku: string | null;
  ean: string | null;
}

/**
 * Structurally compatible with BulkImportProductRow from types.ts.
 * All monetary values are integer cents and quantities are integer milli-units (ADR 002).
 */
export interface CsvImportProductData {
  name: string;
  sku?: string | null;
  ean?: string | null;
  priceCents: number;
  costCents?: number;
  stockMilli?: number;
  unit?: ProductUnit;
  minStockMilli?: number;
  isFavorite?: boolean;
  imageUrl?: string | null;
}

export interface CsvImportPreviewItem {
  /** 1-based data row index (first row after header is 1). */
  rowIndex: number;
  status: 'new' | 'update' | 'error';
  error?: string;
  matchedProductId?: string;
  data?: CsvImportProductData;
}

export interface ParseCsvOptions {
  /** Maximum input size in bytes (default: 10 MiB). */
  maxBytes?: number;
  /** Maximum number of data rows, excluding the header row (default: 10,000). */
  maxRows?: number;
  /** Maximum number of columns per row (default: 100). */
  maxColumns?: number;
  /** Maximum length of any single cell in characters (default: 10,000). */
  maxFieldLength?: number;
}

export const DEFAULT_MAX_CSV_BYTES = 10 * 1024 * 1024;
export const DEFAULT_MAX_CSV_ROWS = 10_000;
export const DEFAULT_MAX_CSV_COLUMNS = 100;
export const DEFAULT_MAX_CSV_FIELD_LENGTH = 10_000;

export interface BuildImportPreviewOptions {
  preset: CsvPreset;
  mapping: CsvColumnMapping;
  existingProducts?: ExistingProductRef[];
  maxRows?: number;
}

export interface ExportableProduct {
  name: string;
  sku?: string | null;
  ean?: string | null;
  priceCents: number;
  costCents: number;
  stockMilli: number;
  unit: ProductUnit;
  minStockMilli: number;
  isFavorite: boolean;
  imageUrl?: string | null;
}

const MERCADIN_HEADERS_PT = [
  'nome',
  'sku',
  'ean',
  'preco',
  'custo',
  'estoque',
  'unidade',
  'estoque_minimo',
  'favorito',
  'imagem',
] as const;

const MERCADIN_HEADERS_EN = [
  'name',
  'sku',
  'ean',
  'price',
  'cost',
  'stock',
  'unit',
  'min_stock',
  'favorite',
  'image',
] as const;

const FIELD_ALIASES: Record<CsvCanonicalField, readonly string[]> = {
  name: ['nome', 'name', 'produto', 'product', 'title', 'titulo', 'descricao', 'description', 'item'],
  sku: [
    'sku',
    'codigo',
    'cod',
    'code',
    'codigo_interno',
    'internal_code',
    'ref',
    'referencia',
    'variant_sku',
  ],
  ean: [
    'ean',
    'ean13',
    'ean_13',
    'barcode',
    'codigo_barras',
    'codigo_de_barras',
    'cod_barras',
    'gtin',
    'upc',
    'variant_barcode',
  ],
  price: [
    'preco',
    'price',
    'valor',
    'preco_venda',
    'sale_price',
    'unit_price',
    'valor_venda',
    'variant_price',
  ],
  cost: [
    'custo',
    'cost',
    'preco_custo',
    'cost_price',
    'valor_custo',
    'custo_unitario',
    'cost_per_item',
  ],
  stock: [
    'estoque',
    'stock',
    'qty',
    'quantidade',
    'qtd',
    'quantity',
    'inventory',
    'saldo',
    'stock_qty',
    'variant_inventory_qty',
  ],
  unit: ['unidade', 'unit', 'un', 'medida', 'uom', 'unidade_medida'],
  minStock: ['estoque_minimo', 'min_stock', 'estoque_min', 'minimo', 'minimum_stock'],
  isFavorite: ['favorito', 'favorite', 'fav', 'destaque', 'featured'],
  imageUrl: ['imagem', 'image', 'image_url', 'image_src', 'foto', 'photo', 'url_imagem', 'img'],
};

function normalizeHeader(header: string): string {
  return header
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s\-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

/**
 * Auto-detects ',' vs ';' by counting unquoted occurrences on the first logical CSV line.
 */
function detectDelimiter(text: string): ',' | ';' {
  let commaCount = 0;
  let semiCount = 0;
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (!inQuotes) {
      if (ch === ',') {
        commaCount++;
      } else if (ch === ';') {
        semiCount++;
      } else if (ch === '\n' || ch === '\r') {
        if (commaCount > 0 || semiCount > 0) {
          break;
        }
      }
    }
  }

  return semiCount > commaCount ? ';' : ',';
}

/**
 * Parses RFC 4180 CSV text into rows keyed by trimmed header name.
 * Handles UTF-8 BOM, CRLF/LF/CR, quoted fields, escaped quotes (""), embedded newlines,
 * and auto-detects ',' vs ';' delimiters.
 */
export function parseCsvText(text: string, options?: ParseCsvOptions): ParsedCsv {
  if (typeof text !== 'string') {
    return { delimiter: ',', headers: [], rows: [] };
  }

  const maxBytes = options?.maxBytes ?? DEFAULT_MAX_CSV_BYTES;
  const maxRows = options?.maxRows ?? DEFAULT_MAX_CSV_ROWS;
  const maxColumns = options?.maxColumns ?? DEFAULT_MAX_CSV_COLUMNS;
  const maxFieldLength = options?.maxFieldLength ?? DEFAULT_MAX_CSV_FIELD_LENGTH;

  // Fast upper-bound rejection before trimming or allocating
  if (text.length > maxBytes) {
    throw new Error(`CSV input exceeds maximum allowed size of ${maxBytes} bytes`);
  }
  const byteLength =
    typeof TextEncoder !== 'undefined'
      ? new TextEncoder().encode(text).byteLength
      : text.length * 3;
  if (byteLength > maxBytes) {
    throw new Error(`CSV input exceeds maximum allowed size of ${maxBytes} bytes`);
  }

  const clean = text.replace(/^\uFEFF/, '');
  if (!clean.trim()) {
    return { delimiter: ',', headers: [], rows: [] };
  }

  const delimiter = detectDelimiter(clean);
  const rawRows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;
  let fieldStartedQuoted = false;

  const pushField = (): void => {
    if (currentRow.length + 1 > maxColumns) {
      throw new Error(`CSV exceeds maximum allowed column count of ${maxColumns}`);
    }
    currentRow.push(currentField);
    currentField = '';
    fieldStartedQuoted = false;
  };

  const pushRow = (): void => {
    if (currentRow.some((cell) => cell.length > 0)) {
      // rawRows includes the header row, so data rows = rawRows.length
      if (rawRows.length > maxRows) {
        throw new Error(`CSV exceeds maximum allowed row count of ${maxRows}`);
      }
      rawRows.push(currentRow);
    }
    currentRow = [];
  };

  const appendChar = (ch: string): void => {
    if (currentField.length + ch.length > maxFieldLength) {
      throw new Error(`CSV field exceeds maximum allowed length of ${maxFieldLength} characters`);
    }
    currentField += ch;
  };

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];

    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          appendChar('"');
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        appendChar(ch);
      }
      continue;
    }

    if (ch === '"' && currentField.length === 0 && !fieldStartedQuoted) {
      inQuotes = true;
      fieldStartedQuoted = true;
      continue;
    }

    if (ch === delimiter) {
      pushField();
      continue;
    }

    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && clean[i + 1] === '\n') {
        i++;
      }
      pushField();
      pushRow();
      continue;
    }

    appendChar(ch);
  }

  // Flush final row if file does not end with a newline
  pushField();
  pushRow();

  if (rawRows.length === 0) {
    return { delimiter, headers: [], rows: [] };
  }

  const headers = rawRows[0].map((h, idx) =>
    idx === 0 ? h.replace(/^\uFEFF/, '').trim() : h.trim(),
  );

  const rows: Record<string, string>[] = [];
  for (let r = 1; r < rawRows.length; r++) {
    const cells = rawRows[r];
    if (!cells.some((c) => c.trim().length > 0)) {
      continue;
    }
    const record: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const header = headers[c];
      if (!header) continue;
      const value = cells[c] ?? '';
      if (!(header in record) || record[header] === '') {
        record[header] = value;
      }
    }
    rows.push(record);
  }

  return { delimiter, headers, rows };
}

function findHeaderByAliases(
  normalizedMap: Map<string, string>,
  aliases: readonly string[],
): string | null {
  for (const alias of aliases) {
    const found = normalizedMap.get(alias);
    if (found !== undefined) {
      return found;
    }
  }
  return null;
}

/**
 * Detects whether CSV headers belong to Shopify Product CSV, Mercadin native CSV,
 * or a generic PT-BR / EN spreadsheet, and returns a suggested column mapping.
 */
export function detectCsvPreset(headers: string[]): {
  preset: CsvPreset;
  mapping: CsvColumnMapping;
} {
  const normalizedMap = new Map<string, string>();
  for (const header of headers) {
    const norm = normalizeHeader(header);
    if (norm && !normalizedMap.has(norm)) {
      normalizedMap.set(norm, header);
    }
  }

  // Shopify Product CSV detection
  const isShopify =
    normalizedMap.has('handle') &&
    (normalizedMap.has('variant_price') ||
      normalizedMap.has('variant_sku') ||
      normalizedMap.has('variant_inventory_qty') ||
      normalizedMap.has('option1_value') ||
      (normalizedMap.has('title') && normalizedMap.has('image_src')));

  if (isShopify) {
    return {
      preset: 'shopify',
      mapping: {
        name: normalizedMap.get('title') ?? null,
        sku: normalizedMap.get('variant_sku') ?? null,
        ean: normalizedMap.get('variant_barcode') ?? null,
        price: normalizedMap.get('variant_price') ?? null,
        cost: normalizedMap.get('cost_per_item') ?? null,
        stock: normalizedMap.get('variant_inventory_qty') ?? null,
        unit: null,
        minStock: null,
        isFavorite: null,
        imageUrl: normalizedMap.get('image_src') ?? normalizedMap.get('variant_image') ?? null,
      },
    };
  }

  // Mercadin native CSV detection (PT or EN export/template)
  const ptExactCount = MERCADIN_HEADERS_PT.filter((h) => normalizedMap.has(h)).length;
  const enExactCount = MERCADIN_HEADERS_EN.filter((h) => normalizedMap.has(h)).length;
  const isMercadinPt =
    (normalizedMap.has('estoque_minimo') &&
      (normalizedMap.has('unidade') ||
        normalizedMap.has('preco') ||
        normalizedMap.has('favorito'))) ||
    ptExactCount >= 7;
  const isMercadinEn =
    (normalizedMap.has('min_stock') &&
      (normalizedMap.has('unit') ||
        normalizedMap.has('price') ||
        normalizedMap.has('favorite'))) ||
    enExactCount >= 7;

  if (isMercadinPt || isMercadinEn) {
    const preferPt = isMercadinPt && ptExactCount >= enExactCount;
    const mapping: CsvColumnMapping = preferPt
      ? {
          name: normalizedMap.get('nome') ?? findHeaderByAliases(normalizedMap, FIELD_ALIASES.name),
          sku: normalizedMap.get('sku') ?? findHeaderByAliases(normalizedMap, FIELD_ALIASES.sku),
          ean: normalizedMap.get('ean') ?? findHeaderByAliases(normalizedMap, FIELD_ALIASES.ean),
          price:
            normalizedMap.get('preco') ?? findHeaderByAliases(normalizedMap, FIELD_ALIASES.price),
          cost: normalizedMap.get('custo') ?? findHeaderByAliases(normalizedMap, FIELD_ALIASES.cost),
          stock:
            normalizedMap.get('estoque') ?? findHeaderByAliases(normalizedMap, FIELD_ALIASES.stock),
          unit:
            normalizedMap.get('unidade') ?? findHeaderByAliases(normalizedMap, FIELD_ALIASES.unit),
          minStock:
            normalizedMap.get('estoque_minimo') ??
            findHeaderByAliases(normalizedMap, FIELD_ALIASES.minStock),
          isFavorite:
            normalizedMap.get('favorito') ??
            findHeaderByAliases(normalizedMap, FIELD_ALIASES.isFavorite),
          imageUrl:
            normalizedMap.get('imagem') ??
            findHeaderByAliases(normalizedMap, FIELD_ALIASES.imageUrl),
        }
      : {
          name: normalizedMap.get('name') ?? findHeaderByAliases(normalizedMap, FIELD_ALIASES.name),
          sku: normalizedMap.get('sku') ?? findHeaderByAliases(normalizedMap, FIELD_ALIASES.sku),
          ean: normalizedMap.get('ean') ?? findHeaderByAliases(normalizedMap, FIELD_ALIASES.ean),
          price:
            normalizedMap.get('price') ?? findHeaderByAliases(normalizedMap, FIELD_ALIASES.price),
          cost: normalizedMap.get('cost') ?? findHeaderByAliases(normalizedMap, FIELD_ALIASES.cost),
          stock:
            normalizedMap.get('stock') ?? findHeaderByAliases(normalizedMap, FIELD_ALIASES.stock),
          unit: normalizedMap.get('unit') ?? findHeaderByAliases(normalizedMap, FIELD_ALIASES.unit),
          minStock:
            normalizedMap.get('min_stock') ??
            findHeaderByAliases(normalizedMap, FIELD_ALIASES.minStock),
          isFavorite:
            normalizedMap.get('favorite') ??
            findHeaderByAliases(normalizedMap, FIELD_ALIASES.isFavorite),
          imageUrl:
            normalizedMap.get('image') ??
            findHeaderByAliases(normalizedMap, FIELD_ALIASES.imageUrl),
        };
    return { preset: 'mercadin', mapping };
  }

  // Generic PT-BR / EN spreadsheet fallback
  return {
    preset: 'generic',
    mapping: {
      name: findHeaderByAliases(normalizedMap, FIELD_ALIASES.name),
      sku: findHeaderByAliases(normalizedMap, FIELD_ALIASES.sku),
      ean: findHeaderByAliases(normalizedMap, FIELD_ALIASES.ean),
      price: findHeaderByAliases(normalizedMap, FIELD_ALIASES.price),
      cost: findHeaderByAliases(normalizedMap, FIELD_ALIASES.cost),
      stock: findHeaderByAliases(normalizedMap, FIELD_ALIASES.stock),
      unit: findHeaderByAliases(normalizedMap, FIELD_ALIASES.unit),
      minStock: findHeaderByAliases(normalizedMap, FIELD_ALIASES.minStock),
      isFavorite: findHeaderByAliases(normalizedMap, FIELD_ALIASES.isFavorite),
      imageUrl: findHeaderByAliases(normalizedMap, FIELD_ALIASES.imageUrl),
    },
  };
}

function parseLocaleNumber(raw: string): number | null {
  if (typeof raw !== 'string') return null;
  let cleaned = raw.replace(/\u00A0/g, ' ').trim();
  if (!cleaned) return null;

  cleaned = cleaned
    .replace(/\b(?:BRL|USD|EUR|GBP|CAD|AUD|JPY)\b/gi, '')
    .replace(/(?:R|US|CA|AU|NZ)\$/gi, '')
    .replace(/[$€£¥]/g, '')
    .replace(/\s+/g, '')
    .trim();

  if (!cleaned) return null;

  let sign = 1;
  if (cleaned.startsWith('-')) {
    sign = -1;
    cleaned = cleaned.slice(1);
  } else if (cleaned.startsWith('+')) {
    cleaned = cleaned.slice(1);
  }

  if (!cleaned || !/^[0-9.,]+$/.test(cleaned)) {
    return null;
  }

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  let normalized: string;

  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      // pt-BR / EU format: 1.234,50
      if (!/^\d{1,3}(?:\.\d{3})*,\d+$/.test(cleaned) && !/^\d+,\d+$/.test(cleaned.replace(/\./g, ''))) {
        return null;
      }
      if ((cleaned.match(/,/g) || []).length > 1) {
        return null;
      }
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      // EN / US format: 1,234.50
      if (!/^\d{1,3}(?:,\d{3})*\.\d+$/.test(cleaned) && !/^\d+\.\d+$/.test(cleaned.replace(/,/g, ''))) {
        return null;
      }
      if ((cleaned.match(/\./g) || []).length > 1) {
        return null;
      }
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    const commaCount = (cleaned.match(/,/g) || []).length;
    if (commaCount > 1) {
      if (!/^\d{1,3}(?:,\d{3})+$/.test(cleaned)) {
        return null;
      }
      normalized = cleaned.replace(/,/g, '');
    } else {
      normalized = cleaned.replace(',', '.');
    }
  } else if (lastDot !== -1) {
    const dotCount = (cleaned.match(/\./g) || []).length;
    if (dotCount > 1) {
      if (!/^\d{1,3}(?:\.\d{3})+$/.test(cleaned)) {
        return null;
      }
      normalized = cleaned.replace(/\./g, '');
    } else {
      normalized = cleaned;
    }
  } else {
    normalized = cleaned;
  }

  if (!/^\d+(?:\.\d+)?$/.test(normalized)) {
    return null;
  }

  const value = Number(normalized) * sign;
  if (!Number.isFinite(value)) {
    return null;
  }
  return value === 0 ? 0 : value;
}

/**
 * Parses a locale-formatted monetary value (e.g. "R$ 1.234,50", "$1,234.50", "€ 12,50", "12.50")
 * into integer cents using Math.round per ADR 002. Returns null for empty or invalid input.
 */
export function parseLocaleMoneyToCents(raw: string): number | null {
  const num = parseLocaleNumber(raw);
  if (num === null) return null;
  const cents = Math.round(num * 100);
  return cents === 0 ? 0 : cents;
}

/**
 * Parses a locale-formatted quantity (e.g. "1,500", "1.234,50", "1,234.50", "10")
 * into integer milli-units (x1000) using Math.round per ADR 002. Returns null for empty or invalid input.
 */
export function parseLocaleQtyToMilli(raw: string): number | null {
  const num = parseLocaleNumber(raw);
  if (num === null) return null;
  const milli = Math.round(num * 1000);
  return milli === 0 ? 0 : milli;
}

function getCell(row: Record<string, string>, header: string | null | undefined): string {
  if (!header) return '';
  const val = row[header];
  return typeof val === 'string' ? val.trim() : '';
}

function normalizeEan(raw: string): string {
  // Shopify/Excel exports occasionally prefix numeric barcodes with a leading apostrophe.
  return raw.replace(/^'(?=\d)/, '').trim();
}

function parseUnit(raw: string): ProductUnit {
  const normalized = raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (
    normalized === 'kg' ||
    normalized === 'kgs' ||
    normalized === 'kilo' ||
    normalized === 'kilos' ||
    normalized === 'quilo' ||
    normalized === 'quilos' ||
    normalized === 'quilograma' ||
    normalized === 'kilogram'
  ) {
    return 'kg';
  }
  return 'un';
}

function parseBoolean(raw: string): boolean {
  const normalized = raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return (
    normalized === '1' ||
    normalized === 'true' ||
    normalized === 'sim' ||
    normalized === 's' ||
    normalized === 'yes' ||
    normalized === 'y' ||
    normalized === 'x' ||
    normalized === 'favorito' ||
    normalized === 'favorite'
  );
}

function findHeaderByNormalizedName(headers: string[], targetNormalized: string): string | null {
  for (const h of headers) {
    if (normalizeHeader(h) === targetNormalized) {
      return h;
    }
  }
  return null;
}

/**
 * Transforms parsed CSV rows into validated import preview items.
 * - For 'shopify' preset: tracks Handle across rows so variant continuation rows inherit Title
 *   (and Image Src if missing), flattens non-default Option1/2/3 Value into "Title - Opt1 / Opt2",
 *   and skips image-only extra rows with no price/SKU/options.
 * - Matches existingProducts by sku (case-insensitive) -> ean -> exact name (case-insensitive).
 */
export function buildImportPreview(
  parsed: ParsedCsv,
  options: BuildImportPreviewOptions,
): CsvImportPreviewItem[] {
  const { preset, mapping, existingProducts = [], maxRows = DEFAULT_MAX_CSV_ROWS } = options;

  if (parsed.rows.length > maxRows) {
    throw new Error(`CSV exceeds maximum allowed row count of ${maxRows}`);
  }

  const bySku = new Map<string, string>();
  const byEan = new Map<string, string>();
  const byName = new Map<string, string>();

  for (const product of existingProducts) {
    const skuKey = product.sku?.trim().toLowerCase();
    if (skuKey && !bySku.has(skuKey)) {
      bySku.set(skuKey, product.id);
    }
    const eanKey = product.ean?.trim();
    if (eanKey && !byEan.has(eanKey)) {
      byEan.set(eanKey, product.id);
    }
    const nameKey = product.name.trim().toLowerCase();
    if (nameKey && !byName.has(nameKey)) {
      byName.set(nameKey, product.id);
    }
  }

  // Shopify-specific auxiliary headers
  const handleHeader =
    preset === 'shopify' ? findHeaderByNormalizedName(parsed.headers, 'handle') : null;
  const option1Header =
    preset === 'shopify' ? findHeaderByNormalizedName(parsed.headers, 'option1_value') : null;
  const option2Header =
    preset === 'shopify' ? findHeaderByNormalizedName(parsed.headers, 'option2_value') : null;
  const option3Header =
    preset === 'shopify' ? findHeaderByNormalizedName(parsed.headers, 'option3_value') : null;
  const variantImageHeader =
    preset === 'shopify' ? findHeaderByNormalizedName(parsed.headers, 'variant_image') : null;

  let currentHandle: string | null = null;
  let currentTitle = '';
  let currentImage: string | null = null;

  const results: CsvImportPreviewItem[] = [];

  for (let i = 0; i < parsed.rows.length; i++) {
    const row = parsed.rows[i];
    const rowIndex = i + 1;

    const rawName = getCell(row, mapping.name);
    const rawSku = getCell(row, mapping.sku);
    const rawEan = normalizeEan(getCell(row, mapping.ean));
    const rawPrice = getCell(row, mapping.price);
    const rawCost = getCell(row, mapping.cost);
    const rawStock = getCell(row, mapping.stock);
    const rawUnit = getCell(row, mapping.unit);
    const rawMinStock = getCell(row, mapping.minStock);
    const rawIsFavorite = getCell(row, mapping.isFavorite);
    const rawImage = getCell(row, mapping.imageUrl);

    let name = rawName;
    let imageUrl = rawImage;

    if (preset === 'shopify') {
      const handle = getCell(row, handleHeader);
      const rawVariantImage = getCell(row, variantImageHeader);
      const rawOptions = [
        getCell(row, option1Header),
        getCell(row, option2Header),
        getCell(row, option3Header),
      ];
      const nonEmptyOptions = rawOptions.filter((opt) => opt.length > 0);
      const nonDefaultOptions = nonEmptyOptions.filter(
        (opt) => opt.toLowerCase() !== 'default title',
      );

      const isContinuation = handle.length > 0 && handle === currentHandle;

      if (handle.length > 0 && handle !== currentHandle) {
        currentHandle = handle;
        currentTitle = rawName;
        currentImage = rawImage || null;
      } else {
        if (rawName) {
          currentTitle = rawName;
        }
        if (!currentImage && rawImage) {
          currentImage = rawImage;
        }
      }

      // Skip Shopify image-only / blank extra gallery rows (no price, SKU, options, barcode, cost, stock)
      const hasVariantData =
        rawPrice.length > 0 ||
        rawSku.length > 0 ||
        rawEan.length > 0 ||
        rawCost.length > 0 ||
        rawStock.length > 0 ||
        nonEmptyOptions.length > 0;

      if (!hasVariantData && (rawImage.length > 0 || rawVariantImage.length > 0 || isContinuation)) {
        continue;
      }

      const baseTitle = rawName || currentTitle;
      name =
        nonDefaultOptions.length > 0
          ? `${baseTitle} - ${nonDefaultOptions.join(' / ')}`
          : baseTitle;

      imageUrl = rawVariantImage || rawImage || currentImage || '';
    }

    if (!name) {
      results.push({ rowIndex, status: 'error', error: 'Missing product name' });
      continue;
    }

    if (!rawPrice) {
      results.push({ rowIndex, status: 'error', error: 'Missing price' });
      continue;
    }

    const priceCents = parseLocaleMoneyToCents(rawPrice);
    if (priceCents === null) {
      results.push({ rowIndex, status: 'error', error: `Invalid price: "${rawPrice}"` });
      continue;
    }
    if (priceCents < 0) {
      results.push({ rowIndex, status: 'error', error: 'Price must be non-negative' });
      continue;
    }

    let costCents: number | undefined;
    if (rawCost) {
      const parsedCost = parseLocaleMoneyToCents(rawCost);
      if (parsedCost === null) {
        results.push({ rowIndex, status: 'error', error: `Invalid cost: "${rawCost}"` });
        continue;
      }
      if (parsedCost < 0) {
        results.push({ rowIndex, status: 'error', error: 'Cost must be non-negative' });
        continue;
      }
      costCents = parsedCost;
    }

    let stockMilli: number | undefined;
    if (rawStock) {
      const parsedStock = parseLocaleQtyToMilli(rawStock);
      if (parsedStock === null) {
        results.push({ rowIndex, status: 'error', error: `Invalid stock quantity: "${rawStock}"` });
        continue;
      }
      stockMilli = parsedStock;
    }

    let minStockMilli: number | undefined;
    if (rawMinStock) {
      const parsedMin = parseLocaleQtyToMilli(rawMinStock);
      if (parsedMin === null) {
        results.push({
          rowIndex,
          status: 'error',
          error: `Invalid minimum stock: "${rawMinStock}"`,
        });
        continue;
      }
      if (parsedMin < 0) {
        results.push({ rowIndex, status: 'error', error: 'Minimum stock must be non-negative' });
        continue;
      }
      minStockMilli = parsedMin;
    }

    const data: CsvImportProductData = {
      name,
      priceCents,
      unit: mapping.unit ? parseUnit(rawUnit) : 'un',
    };

    if (mapping.sku) {
      data.sku = rawSku || null;
    }
    if (mapping.ean) {
      data.ean = rawEan || null;
    }
    if (costCents !== undefined) {
      data.costCents = costCents;
    }
    if (stockMilli !== undefined) {
      data.stockMilli = stockMilli;
    }
    if (minStockMilli !== undefined) {
      data.minStockMilli = minStockMilli;
    }
    if (mapping.isFavorite && rawIsFavorite.length > 0) {
      data.isFavorite = parseBoolean(rawIsFavorite);
    }
    if (imageUrl) {
      data.imageUrl = imageUrl;
    }

    // Match existing products: sku (case-insensitive) -> ean -> exact name (case-insensitive)
    const matchedId =
      (rawSku ? bySku.get(rawSku.toLowerCase()) : undefined) ??
      (rawEan ? byEan.get(rawEan) : undefined) ??
      byName.get(name.toLowerCase());

    if (matchedId) {
      results.push({
        rowIndex,
        status: 'update',
        matchedProductId: matchedId,
        data,
      });
    } else {
      results.push({
        rowIndex,
        status: 'new',
        data,
      });
    }
  }

  return results;
}

function escapeCsvCell(value: string, delimiter: ',' | ';'): string {
  let safe = value;
  if (
    (/^[=+\-@\t\r]/.test(safe) || /^\s+[=+\-@]/.test(safe)) &&
    !/^[+-]\d+(?:[.,]\d+)?$/.test(safe)
  ) {
    safe = `'${safe}`;
  }
  if (
    safe.includes(delimiter) ||
    safe.includes('"') ||
    safe.includes('\n') ||
    safe.includes('\r')
  ) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function formatCentsForCsv(cents: number, delimiter: ',' | ';'): string {
  const fixed = (Math.round(cents) / 100).toFixed(2);
  return delimiter === ';' ? fixed.replace('.', ',') : fixed;
}

function formatMilliForCsv(milli: number, unit: ProductUnit, delimiter: ',' | ';'): string {
  const rounded = Math.round(milli);
  let str: string;
  if (unit === 'kg') {
    str = (rounded / 1000).toFixed(3);
  } else if (rounded % 1000 === 0) {
    str = String(rounded / 1000);
  } else {
    str = (rounded / 1000).toFixed(3).replace(/\.?0+$/, '');
  }
  return delimiter === ';' ? str.replace('.', ',') : str;
}

/**
 * Exports products to RFC 4180 CSV in Mercadin's native format.
 * Defaults to ';' delimiter with ',' decimal separator for seamless PT-BR Excel compatibility.
 */
export function exportProductsToCsv(
  products: ExportableProduct[],
  delimiter: ',' | ';' = ';',
): string {
  const lines: string[] = [MERCADIN_HEADERS_PT.join(delimiter)];

  for (const product of products) {
    const favoriteStr =
      delimiter === ';'
        ? product.isFavorite
          ? 'sim'
          : 'nao'
        : product.isFavorite
          ? 'true'
          : 'false';

    const row = [
      product.name,
      product.sku ?? '',
      product.ean ?? '',
      formatCentsForCsv(product.priceCents, delimiter),
      formatCentsForCsv(product.costCents, delimiter),
      formatMilliForCsv(product.stockMilli, product.unit, delimiter),
      product.unit,
      formatMilliForCsv(product.minStockMilli, product.unit, delimiter),
      favoriteStr,
      product.imageUrl ?? '',
    ];

    lines.push(row.map((cell) => escapeCsvCell(cell, delimiter)).join(delimiter));
  }

  return lines.join('\r\n');
}

/**
 * Generates a ready-to-fill Mercadin CSV template with two example rows ('un' and 'kg').
 */
export function generateMercadinCsvTemplate(language: 'pt' | 'en' = 'pt'): string {
  if (language === 'en') {
    const lines = [
      MERCADIN_HEADERS_EN.join(','),
      'Whole Milk 1L,MILK-1L,7891000100103,6.50,4.20,24,un,6,true,',
      'Ground Beef,BEEF-KG,,39.90,28.50,12.500,kg,3.000,false,',
    ];
    return lines.join('\r\n');
  }

  const lines = [
    MERCADIN_HEADERS_PT.join(';'),
    'Leite Integral 1L;LEITE-1L;7891000100103;6,50;4,20;24;un;6;sim;',
    'Patinho Moído;CARNE-KG;;39,90;28,50;12,500;kg;3,000;nao;',
  ];
  return lines.join('\r\n');
}
