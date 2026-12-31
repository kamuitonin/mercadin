import type { Product } from '@mercadin/core';
import { AiProviderError } from './errors.js';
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
import { extractStockViaProxy } from './proxy.js';
import { matchExtractedItemsToCatalog, type MatchCatalogOptions } from './matcher.js';
import type {
  AiProvider,
  StockEntryDraft,
  StockEntryDraftInput,
  StockReceiptDraft,
} from './schemas.js';

export type AiFallbackConfig =
  | {
      provider: 'gemini';
      apiKey: string;
      model?: string;
    }
  | {
      provider: 'ollama';
      baseUrl?: string;
      model?: string;
    };

export interface CreateStockEntryDraftOptions {
  provider?: AiProvider;
  apiKey?: string;
  baseUrl?: string;
  proxyUrl?: string;
  fallback?: AiFallbackConfig;
  input: StockEntryDraftInput;
  catalogProducts: Product[];
  model?: string;
  fetchImpl?: FetchLike;
  matchOptions?: MatchCatalogOptions;
}

async function runDirectProvider(params: {
  provider: 'gemini' | 'ollama';
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  input: StockEntryDraftInput;
  fetchImpl?: FetchLike;
}): Promise<{ receiptDraft: StockReceiptDraft; model: string }> {
  const model =
    params.model?.trim() ||
    (params.provider === 'ollama' ? DEFAULT_OLLAMA_MODEL : DEFAULT_GEMINI_MODEL);

  const receiptDraft =
    params.provider === 'ollama'
      ? params.input.kind === 'text'
        ? await extractStockFromTextWithOllama({
            baseUrl: params.baseUrl,
            text: params.input.text,
            model,
            fetchImpl: params.fetchImpl,
          })
        : await extractStockFromImageWithOllama({
            baseUrl: params.baseUrl,
            imageBase64: params.input.imageBase64,
            mimeType: params.input.mimeType,
            extraInstructions: params.input.extraInstructions,
            model,
            fetchImpl: params.fetchImpl,
          })
      : params.input.kind === 'text'
        ? await extractStockFromText({
            apiKey: params.apiKey ?? '',
            text: params.input.text,
            model,
            fetchImpl: params.fetchImpl,
          })
        : await extractStockFromImage({
            apiKey: params.apiKey ?? '',
            imageBase64: params.input.imageBase64,
            mimeType: params.input.mimeType,
            extraInstructions: params.input.extraInstructions,
            model,
            fetchImpl: params.fetchImpl,
          });

  return { receiptDraft, model };
}

/**
 * Orchestrates optional server proxy, Gemini Flash (BYOK), or Ollama (local/LAN) extraction
 * and local deterministic catalog matching.
 * Never persists to SQLite and never calculates final financial totals; the returned draft
 * is always marked `requiresHumanReview: true`.
 */
export async function createStockEntryDraft(
  options: CreateStockEntryDraftOptions
): Promise<StockEntryDraft> {
  const requestedProvider: AiProvider = options.provider ?? 'gemini';
  let effectiveProvider: AiProvider = requestedProvider;
  let effectiveModel: string;
  let receiptDraft: StockReceiptDraft;

  if (requestedProvider === 'proxy') {
    try {
      const result = await extractStockViaProxy({
        proxyUrl: options.proxyUrl,
        input: options.input,
        fetchImpl: options.fetchImpl,
      });
      receiptDraft = result.draft;
      effectiveModel = result.model;
    } catch (error) {
      const fb = options.fallback;
      const canFallback =
        error instanceof AiProviderError &&
        fb !== undefined &&
        (fb.provider === 'ollama' || fb.apiKey.trim().length > 0);
      if (!canFallback) {
        throw error;
      }
      const fallbackResult = await runDirectProvider({
        provider: fb.provider,
        apiKey: fb.provider === 'gemini' ? fb.apiKey : undefined,
        baseUrl: fb.provider === 'ollama' ? fb.baseUrl : undefined,
        model: fb.model,
        input: options.input,
        fetchImpl: options.fetchImpl,
      });
      effectiveProvider = fb.provider;
      effectiveModel = fallbackResult.model;
      receiptDraft = fallbackResult.receiptDraft;
    }
  } else {
    const directResult = await runDirectProvider({
      provider: requestedProvider,
      apiKey: options.apiKey,
      baseUrl: options.baseUrl,
      model: options.model,
      input: options.input,
      fetchImpl: options.fetchImpl,
    });
    effectiveModel = directResult.model;
    receiptDraft = directResult.receiptDraft;
  }

  const matchedItems = matchExtractedItemsToCatalog(
    receiptDraft.items,
    options.catalogProducts,
    options.matchOptions
  );

  return {
    provider: effectiveProvider,
    source: options.input.kind,
    model: effectiveModel,
    generatedAt: new Date().toISOString(),
    requiresHumanReview: true,
    supplierName: receiptDraft.supplierName,
    documentDate: receiptDraft.documentDate,
    rawNotes: receiptDraft.rawNotes,
    items: matchedItems,
  };
}
