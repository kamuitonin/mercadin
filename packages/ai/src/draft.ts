import type { Product } from '@mercadin/core';
import {
  DEFAULT_GEMINI_MODEL,
  extractStockFromImage,
  extractStockFromText,
  type FetchLike,
} from './gemini.js';
import {
  DEFAULT_OLLAMA_MODEL,
  extractStockFromImageWithOllama,
  extractStockFromTextWithOllama,
} from './ollama.js';
import { matchExtractedItemsToCatalog, type MatchCatalogOptions } from './matcher.js';
import type { AiProvider, StockEntryDraft, StockEntryDraftInput } from './schemas.js';

export interface CreateStockEntryDraftOptions {
  provider?: AiProvider;
  apiKey?: string;
  baseUrl?: string;
  input: StockEntryDraftInput;
  catalogProducts: Product[];
  model?: string;
  fetchImpl?: FetchLike;
  matchOptions?: MatchCatalogOptions;
}

/**
 * Orchestrates optional Gemini Flash (BYOK) or Ollama (local/LAN) extraction
 * and local deterministic catalog matching.
 * Never persists to SQLite and never calculates final financial totals; the returned draft
 * is always marked `requiresHumanReview: true`.
 */
export async function createStockEntryDraft(
  options: CreateStockEntryDraftOptions
): Promise<StockEntryDraft> {
  const provider: AiProvider = options.provider ?? 'gemini';
  const model =
    options.model?.trim() ||
    (provider === 'ollama' ? DEFAULT_OLLAMA_MODEL : DEFAULT_GEMINI_MODEL);

  const receiptDraft =
    provider === 'ollama'
      ? options.input.kind === 'text'
        ? await extractStockFromTextWithOllama({
            baseUrl: options.baseUrl,
            text: options.input.text,
            model,
            fetchImpl: options.fetchImpl,
          })
        : await extractStockFromImageWithOllama({
            baseUrl: options.baseUrl,
            imageBase64: options.input.imageBase64,
            mimeType: options.input.mimeType,
            extraInstructions: options.input.extraInstructions,
            model,
            fetchImpl: options.fetchImpl,
          })
      : options.input.kind === 'text'
        ? await extractStockFromText({
            apiKey: options.apiKey ?? '',
            text: options.input.text,
            model,
            fetchImpl: options.fetchImpl,
          })
        : await extractStockFromImage({
            apiKey: options.apiKey ?? '',
            imageBase64: options.input.imageBase64,
            mimeType: options.input.mimeType,
            extraInstructions: options.input.extraInstructions,
            model,
            fetchImpl: options.fetchImpl,
          });

  const matchedItems = matchExtractedItemsToCatalog(
    receiptDraft.items,
    options.catalogProducts,
    options.matchOptions
  );

  return {
    provider,
    source: options.input.kind,
    model,
    generatedAt: new Date().toISOString(),
    requiresHumanReview: true,
    supplierName: receiptDraft.supplierName,
    documentDate: receiptDraft.documentDate,
    rawNotes: receiptDraft.rawNotes,
    items: matchedItems,
  };
}
