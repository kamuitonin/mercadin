import { z } from 'zod';
import type { Product, ProductUnit } from '@mercadin/core';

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

const OptionalTrimmedString = z
  .string()
  .trim()
  .transform((v) => (v.length === 0 ? null : v))
  .nullable()
  .optional()
  .transform((v) => (v === undefined ? null : v));

export const ExtractedStockItemSchema = z.object({
  rawName: z.string().trim().min(1, 'rawName must be a non-empty string'),
  ean: OptionalTrimmedString,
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
  notes: OptionalTrimmedString,
});

export type ExtractedStockItem = z.infer<typeof ExtractedStockItemSchema>;

export const StockReceiptDraftSchema = z.object({
  items: z.array(ExtractedStockItemSchema).min(1, 'Receipt draft must contain at least one item'),
  supplierName: OptionalTrimmedString,
  documentDate: OptionalTrimmedString,
  rawNotes: OptionalTrimmedString,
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
