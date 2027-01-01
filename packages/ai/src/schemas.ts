import { z } from 'zod';
import type { Product, ProductUnit } from '@mercadin/core';

export const MAX_EXTRACTED_ITEMS = 500;
const MAX_STRING_FIELD_LENGTH = 500;
const MAX_NOTES_FIELD_LENGTH = 2_000;

export const ProductUnitSchema = z.enum(['un', 'kg']) satisfies z.ZodType<ProductUnit>;

const OptionalPositiveNumber = z
  .number()
  .finite()
  .positive()
  .nullable()
  .optional()
  .transform((v) => (v === undefined ? null : v));

const OptionalNonNegativeInt = z
  .number()
  .finite()
  .min(0)
  .transform((v) => Math.round(v))
  .nullable()
  .optional()
  .transform((v) => (v === undefined ? null : v));

const optionalTrimmedString = (maxLength = MAX_STRING_FIELD_LENGTH) =>
  z
    .string()
    .trim()
    .max(maxLength)
    .transform((v) => (v.length === 0 ? null : v))
    .nullable()
    .optional()
    .transform((v) => (v === undefined ? null : v));

export const ExtractedStockItemSchema = z.object({
  rawName: z
    .string()
    .trim()
    .min(1, 'rawName must be a non-empty string')
    .max(MAX_STRING_FIELD_LENGTH, `rawName must be at most ${MAX_STRING_FIELD_LENGTH} characters`),
  ean: optionalTrimmedString(64),
  unit: ProductUnitSchema.default('un'),
  quantity: z.number().finite().positive('quantity must be greater than zero'),
  packageCount: OptionalPositiveNumber,
  unitsPerPackage: OptionalPositiveNumber,
  unitCostCents: OptionalNonNegativeInt,
  totalCostCents: OptionalNonNegativeInt,
  confidence: z
    .number()
    .finite()
    .min(0)
    .max(1)
    .nullable()
    .optional()
    .transform((v) => (v === undefined ? null : v)),
  notes: optionalTrimmedString(1_000),
});

export type ExtractedStockItem = z.infer<typeof ExtractedStockItemSchema>;

export const StockReceiptDraftSchema = z.object({
  items: z
    .array(ExtractedStockItemSchema)
    .min(1, 'Receipt draft must contain at least one item')
    .max(MAX_EXTRACTED_ITEMS, `Receipt draft must contain at most ${MAX_EXTRACTED_ITEMS} items`),
  supplierName: optionalTrimmedString(300),
  documentDate: optionalTrimmedString(64),
  rawNotes: optionalTrimmedString(MAX_NOTES_FIELD_LENGTH),
});

export type StockReceiptDraft = z.infer<typeof StockReceiptDraftSchema>;

export type MatchReason = 'ean_exact' | 'name_fuzzy' | 'unmatched';

export interface CatalogMatchSuggestion {
  product: Product;
  score: number;
  reason: Exclude<MatchReason, 'unmatched'>;
}

export interface MatchedStockDraftItem {
  extracted: ExtractedStockItem;
  matchedProduct: Product | null;
  matchReason: MatchReason;
  confidence: number;
  suggestions: CatalogMatchSuggestion[];
}

export type StockEntryDraftInput =
  | {
      kind: 'text';
      text: string;
    }
  | {
      kind: 'image';
      imageBase64: string;
      mimeType: string;
      extraInstructions?: string;
    };

export type AiProvider = 'gemini' | 'ollama' | 'proxy';

export interface StockEntryDraft {
  provider: AiProvider;
  source: StockEntryDraftInput['kind'];
  model: string;
  generatedAt: string;
  requiresHumanReview: true;
  supplierName: string | null;
  documentDate: string | null;
  rawNotes: string | null;
  items: MatchedStockDraftItem[];
}
