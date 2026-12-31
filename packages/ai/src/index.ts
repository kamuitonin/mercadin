export {
  AiMissingApiKeyError,
  AiProviderError,
  AiValidationError,
} from './errors.js';

export {
  ProductUnitSchema,
  ExtractedStockItemSchema,
  StockReceiptDraftSchema,
  type AiProvider,
  type ExtractedStockItem,
  type StockReceiptDraft,
  type MatchReason,
  type CatalogMatchSuggestion,
  type MatchedStockDraftItem,
  type StockEntryDraftInput,
  type StockEntryDraft,
} from './schemas.js';

export {
  DEFAULT_GEMINI_MODEL,
  extractStockFromText,
  extractStockFromImage,
  type FetchLike,
  type ExtractStockBaseOptions,
  type ExtractStockFromTextOptions,
  type ExtractStockFromImageOptions,
} from './gemini.js';

export {
  DEFAULT_OLLAMA_BASE_URL,
  DEFAULT_OLLAMA_MODEL,
  checkOllamaConnection,
  extractStockFromTextWithOllama,
  extractStockFromImageWithOllama,
  type CheckOllamaConnectionOptions,
  type OllamaConnectionResult,
  type ExtractStockOllamaBaseOptions,
  type ExtractStockFromTextWithOllamaOptions,
  type ExtractStockFromImageWithOllamaOptions,
} from './ollama.js';

export {
  DEFAULT_FUZZY_MATCH_THRESHOLD,
  DEFAULT_MAX_SUGGESTIONS,
  normalizeForMatch,
  matchExtractedItemsToCatalog,
  type MatchCatalogOptions,
} from './matcher.js';

export {
  DEFAULT_AI_PROXY_URL,
  extractStockViaProxy,
  type ExtractStockViaProxyOptions,
  type ProxyExtractionResult,
} from './proxy.js';

export {
  createStockEntryDraft,
  type AiFallbackConfig,
  type CreateStockEntryDraftOptions,
} from './draft.js';
