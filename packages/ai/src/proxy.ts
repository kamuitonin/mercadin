import { AiProviderError, AiValidationError } from './errors.js';
import { DEFAULT_GEMINI_MODEL, type FetchLike } from './gemini.js';
import {
  StockReceiptDraftSchema,
  type StockEntryDraftInput,
  type StockReceiptDraft,
} from './schemas.js';
import {
  assertMaxLength,
  fetchWithTimeout,
  MAX_EXTRA_INSTRUCTIONS_LENGTH,
  MAX_IMAGE_BASE64_LENGTH,
  MAX_RESPONSE_BYTES,
  MAX_TEXT_INPUT_LENGTH,
  readResponseTextWithLimit,
  sanitizeErrorBody,
  sanitizeErrorMessage,
  validateProxyUrl,
} from './security.js';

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
  const rawEndpoint = options.proxyUrl?.trim() || DEFAULT_AI_PROXY_URL;
  const endpoint = validateProxyUrl(rawEndpoint);
  const fetchFn = options.fetchImpl ?? globalThis.fetch;

  if (options.input.kind === 'text') {
    assertMaxLength(options.input.text.trim(), MAX_TEXT_INPUT_LENGTH, 'text');
  } else {
    assertMaxLength(options.input.imageBase64.trim(), MAX_IMAGE_BASE64_LENGTH, 'imageBase64');
    if (options.input.extraInstructions) {
      assertMaxLength(
        options.input.extraInstructions.trim(),
        MAX_EXTRA_INSTRUCTIONS_LENGTH,
        'extraInstructions'
      );
    }
  }

  if (typeof fetchFn !== 'function') {
    throw new AiProviderError('No fetch implementation is available in this runtime.');
  }

  let response: Response;
  try {
    response = await fetchWithTimeout(fetchFn, endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(options.input),
    });
  } catch (error) {
    throw new AiProviderError(
      error instanceof Error
        ? `Network error calling AI proxy: ${sanitizeErrorMessage(error.message)}`
        : 'Network error calling AI proxy',
      { cause: error }
    );
  }

  const responseText = await readResponseTextWithLimit(response, MAX_RESPONSE_BYTES, 'AI proxy');
  if (!response.ok) {
    throw new AiProviderError(`AI proxy returned HTTP ${response.status}`, {
      status: response.status,
      providerBody: sanitizeErrorBody(responseText),
    });
  }

  let envelope: ProxyResponseEnvelope;
  try {
    envelope = JSON.parse(responseText) as ProxyResponseEnvelope;
  } catch (error) {
    throw new AiValidationError('AI proxy response was not valid JSON.', {
      rawOutput: sanitizeErrorBody(responseText),
      cause: error,
    });
  }

  const validation = StockReceiptDraftSchema.safeParse(envelope.draft);
  if (!validation.success) {
    throw new AiValidationError('AI proxy draft did not match StockReceiptDraftSchema.', {
      issues: validation.error.issues,
      rawOutput: sanitizeErrorBody(responseText),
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
