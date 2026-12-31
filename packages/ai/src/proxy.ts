import { AiProviderError, AiValidationError } from './errors.js';
import { DEFAULT_GEMINI_MODEL, type FetchLike } from './gemini.js';
import {
  StockReceiptDraftSchema,
  type StockEntryDraftInput,
  type StockReceiptDraft,
} from './schemas.js';

export const DEFAULT_AI_PROXY_URL = '/api/v1/ai/extract';

export interface ExtractStockViaProxyOptions {
  proxyUrl?: string;
  input: StockEntryDraftInput;
  fetchImpl?: FetchLike;
}

export interface ProxyExtractionResult {
  draft: StockReceiptDraft;
  model: string;
}

interface ProxyResponseEnvelope {
  draft?: unknown;
  model?: unknown;
  error?: unknown;
}

export async function extractStockViaProxy(
  options: ExtractStockViaProxyOptions
): Promise<ProxyExtractionResult> {
  const endpoint = options.proxyUrl?.trim() || DEFAULT_AI_PROXY_URL;
  const fetchFn = options.fetchImpl ?? globalThis.fetch;

  if (typeof fetchFn !== 'function') {
    throw new AiProviderError('No fetch implementation is available in this runtime.');
  }

  let response: Response;
  try {
    response = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(options.input),
    });
  } catch (error) {
    throw new AiProviderError(
      error instanceof Error
        ? `Network error calling AI proxy: ${error.message}`
        : 'Network error calling AI proxy',
      { cause: error }
    );
  }

  const responseText = await response.text();
  if (!response.ok) {
    throw new AiProviderError(`AI proxy returned HTTP ${response.status}`, {
      status: response.status,
      providerBody: responseText,
    });
  }

  let envelope: ProxyResponseEnvelope;
  try {
    envelope = JSON.parse(responseText) as ProxyResponseEnvelope;
  } catch (error) {
    throw new AiValidationError('AI proxy response was not valid JSON.', {
      rawOutput: responseText,
      cause: error,
    });
  }

  const validation = StockReceiptDraftSchema.safeParse(envelope.draft);
  if (!validation.success) {
    throw new AiValidationError('AI proxy draft did not match StockReceiptDraftSchema.', {
      issues: validation.error.issues,
      rawOutput: responseText,
    });
  }

  const model =
    typeof envelope.model === 'string' && envelope.model.trim().length > 0
      ? envelope.model.trim()
      : DEFAULT_GEMINI_MODEL;

  return {
    draft: validation.data,
    model,
  };
}
