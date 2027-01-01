import { AiProviderError, AiValidationError } from './errors.js';
import type { FetchLike } from './gemini.js';
import { StockReceiptDraftSchema, type StockReceiptDraft } from './schemas.js';
import {
  assertMaxLength,
  fetchWithTimeout,
  formatExtraInstructions,
  MAX_IMAGE_BASE64_LENGTH,
  MAX_RESPONSE_BYTES,
  MAX_TEXT_INPUT_LENGTH,
  readResponseTextWithLimit,
  sanitizeErrorBody,
  sanitizeErrorMessage,
  validateOllamaBaseUrl,
} from './security.js';

export const DEFAULT_OLLAMA_BASE_URL = 'http://localhost:11434';
export const DEFAULT_OLLAMA_MODEL = 'llama3.2';

export interface CheckOllamaConnectionOptions {
  baseUrl?: string;
  fetchImpl?: FetchLike;
}

export interface OllamaConnectionResult {
  ok: boolean;
  models: string[];
  error?: string;
}

export interface ExtractStockOllamaBaseOptions {
  baseUrl?: string;
  model?: string;
  fetchImpl?: FetchLike;
}

export interface ExtractStockFromTextWithOllamaOptions extends ExtractStockOllamaBaseOptions {
  text: string;
}

export interface ExtractStockFromImageWithOllamaOptions extends ExtractStockOllamaBaseOptions {
  imageBase64: string;
  mimeType?: string;
  extraInstructions?: string;
}

const OLLAMA_SYSTEM_PROMPT = [
  'You are a stock receipt extraction assistant for a Brazilian neighborhood grocery store (Mercadin).',
  'Extract purchased items from the provided receipt, invoice, note, or photo.',
  'Return ONLY a valid JSON object matching this exact structure:',
  '{',
  '  "supplierName": string | null,',
  '  "documentDate": string | null,',
  '  "rawNotes": string | null,',
  '  "items": [',
  '    {',
  '      "rawName": string,',
  '      "ean": string | null,',
  '      "unit": "un" | "kg",',
  '      "quantity": number (> 0),',
  '      "packageCount": number | null,',
  '      "unitsPerPackage": number | null,',
  '      "unitCostCents": integer | null,',
  '      "totalCostCents": integer | null,',
  '      "confidence": number (0..1) | null,',
  '      "notes": string | null',
  '    }',
  '  ]',
  '}',
  'Rules:',
  '- Convert BRL monetary values to integer cents (e.g. R$ 5,50 -> 550).',
  '- Do NOT invent prices, EAN codes, or quantities that are not present; use null when absent.',
  '- Use unit "kg" for weighted items and "un" for discrete units/packs.',
  '- If a package multiplier is shown (e.g. "2 cx x 12 un"), fill packageCount, unitsPerPackage, and quantity.',
  '- Never calculate final store totals or profits; extract only the draft items for human review.',
].join('\n');

interface OllamaTagsResponse {
  models?: Array<{
    name?: string;
    model?: string;
  }>;
}

interface OllamaChatResponse {
  message?: {
    role?: string;
    content?: string;
  };
  response?: string;
  error?: string;
}

function normalizeBaseUrl(baseUrl?: string): string {
  const raw = baseUrl?.trim() || DEFAULT_OLLAMA_BASE_URL;
  return validateOllamaBaseUrl(raw);
}

function stripMarkdownJsonFence(text: string): string {
  const trimmed = text.trim();
  const match = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return match ? match[1].trim() : trimmed;
}

/**
 * Probes an Ollama server (`GET {baseUrl}/api/tags`) and returns the list of installed models.
 * Handles network and HTTP errors gracefully without throwing.
 */
export async function checkOllamaConnection(
  options: CheckOllamaConnectionOptions = {}
): Promise<OllamaConnectionResult> {
  let baseUrl: string;
  try {
    baseUrl = normalizeBaseUrl(options.baseUrl);
  } catch (error) {
    return {
      ok: false,
      models: [],
      error: error instanceof Error ? error.message : 'Invalid Ollama base URL.',
    };
  }

  const fetchFn = options.fetchImpl ?? globalThis.fetch;

  if (typeof fetchFn !== 'function') {
    return {
      ok: false,
      models: [],
      error: 'No fetch implementation is available in this runtime.',
    };
  }

  let response: Response;
  try {
    response = await fetchWithTimeout(fetchFn, `${baseUrl}/api/tags`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
  } catch (error) {
    return {
      ok: false,
      models: [],
      error:
        error instanceof Error
          ? `Could not reach Ollama at ${baseUrl}: ${sanitizeErrorMessage(error.message)}`
          : `Could not reach Ollama at ${baseUrl}`,
    };
  }

  let responseText: string;
  try {
    responseText = await readResponseTextWithLimit(response, MAX_RESPONSE_BYTES, 'Ollama');
  } catch (error) {
    return {
      ok: false,
      models: [],
      error: error instanceof Error ? error.message : 'Ollama response exceeded size limit.',
    };
  }

  if (!response.ok) {
    const body = sanitizeErrorBody(responseText);
    return {
      ok: false,
      models: [],
      error: body
        ? `Ollama returned HTTP ${response.status}: ${body}`
        : `Ollama returned HTTP ${response.status}`,
    };
  }

  try {
    const data = JSON.parse(responseText) as OllamaTagsResponse;
    const models = Array.isArray(data.models)
      ? data.models
          .map((entry) => entry.name ?? entry.model ?? '')
          .filter((name): name is string => name.trim().length > 0)
      : [];

    return { ok: true, models };
  } catch (error) {
    return {
      ok: false,
      models: [],
      error:
        error instanceof Error
          ? `Invalid JSON from Ollama /api/tags: ${sanitizeErrorMessage(error.message)}`
          : 'Invalid JSON from Ollama /api/tags',
    };
  }
}

async function callOllamaChatAndValidate(options: {
  baseUrl?: string;
  model?: string;
  fetchImpl?: FetchLike;
  userMessage: { role: 'user'; content: string; images?: string[] };
}): Promise<StockReceiptDraft> {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const model = options.model?.trim() || DEFAULT_OLLAMA_MODEL;
  const fetchFn = options.fetchImpl ?? globalThis.fetch;

  if (typeof fetchFn !== 'function') {
    throw new AiProviderError('No fetch implementation is available in this runtime.');
  }

  const endpoint = `${baseUrl}/api/chat`;
  const payload = {
    model,
    stream: false,
    format: 'json',
    messages: [
      { role: 'system', content: OLLAMA_SYSTEM_PROMPT },
      options.userMessage,
    ],
  };

  let response: Response;
  try {
    response = await fetchWithTimeout(fetchFn, endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch (error) {
    throw new AiProviderError(
      error instanceof Error
        ? `Network error calling Ollama API (${baseUrl}): ${sanitizeErrorMessage(error.message)}`
        : `Network error calling Ollama API (${baseUrl})`,
      { cause: error }
    );
  }

  const responseText = await readResponseTextWithLimit(response, MAX_RESPONSE_BYTES, 'Ollama API');
  if (!response.ok) {
    throw new AiProviderError(`Ollama API returned HTTP ${response.status}`, {
      status: response.status,
      providerBody: sanitizeErrorBody(responseText),
    });
  }

  let parsedBody: OllamaChatResponse;
  try {
    parsedBody = JSON.parse(responseText) as OllamaChatResponse;
  } catch (error) {
    throw new AiValidationError('Ollama API response envelope was not valid JSON.', {
      rawOutput: sanitizeErrorBody(responseText),
      cause: error,
    });
  }

  const rawContent = parsedBody.message?.content ?? parsedBody.response;
  if (typeof rawContent !== 'string' || rawContent.trim().length === 0) {
    throw new AiValidationError('Ollama API returned an empty message payload.', {
      rawOutput: sanitizeErrorBody(responseText),
    });
  }

  const cleanedJson = stripMarkdownJsonFence(rawContent);
  let draftJson: unknown;
  try {
    draftJson = JSON.parse(cleanedJson);
  } catch (error) {
    throw new AiValidationError('Ollama output was not valid JSON.', {
      rawOutput: sanitizeErrorBody(rawContent),
      cause: error,
    });
  }

  const validation = StockReceiptDraftSchema.safeParse(draftJson);
  if (!validation.success) {
    throw new AiValidationError('Ollama output did not match StockReceiptDraftSchema.', {
      issues: validation.error.issues,
      rawOutput: sanitizeErrorBody(rawContent),
    });
  }

  return validation.data;
}

export async function extractStockFromTextWithOllama(
  options: ExtractStockFromTextWithOllamaOptions
): Promise<StockReceiptDraft> {
  const text = options.text.trim();
  if (!text) {
    throw new AiValidationError('Input text for stock extraction must not be empty.');
  }
  assertMaxLength(text, MAX_TEXT_INPUT_LENGTH, 'text');

  return callOllamaChatAndValidate({
    baseUrl: options.baseUrl,
    model: options.model,
    fetchImpl: options.fetchImpl,
    userMessage: {
      role: 'user',
      content: `Extract stock entry items from the following text:\n\n${text}`,
    },
  });
}

export async function extractStockFromImageWithOllama(
  options: ExtractStockFromImageWithOllamaOptions
): Promise<StockReceiptDraft> {
  const imageBase64 = options.imageBase64.trim();
  if (!imageBase64) {
    throw new AiValidationError('imageBase64 must not be empty.');
  }
  assertMaxLength(imageBase64, MAX_IMAGE_BASE64_LENGTH, 'imageBase64');

  const formattedExtra = formatExtraInstructions(options.extraInstructions);
  const prompt = formattedExtra
    ? `Extract stock entry items from this receipt image.\n${formattedExtra}`
    : 'Extract stock entry items from this receipt image.';

  return callOllamaChatAndValidate({
    baseUrl: options.baseUrl,
    model: options.model,
    fetchImpl: options.fetchImpl,
    userMessage: {
      role: 'user',
      content: prompt,
      images: [imageBase64],
    },
  });
}
