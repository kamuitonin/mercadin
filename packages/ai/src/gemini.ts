import { AiMissingApiKeyError, AiProviderError, AiValidationError } from './errors.js';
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
} from './security.js';

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

export type FetchLike = typeof fetch;

export interface ExtractStockBaseOptions {
  apiKey: string;
  model?: string;
  fetchImpl?: FetchLike;
}

export interface ExtractStockFromTextOptions extends ExtractStockBaseOptions {
  text: string;
}

export interface ExtractStockFromImageOptions extends ExtractStockBaseOptions {
  imageBase64: string;
  mimeType: string;
  extraInstructions?: string;
}

const SYSTEM_PROMPT = [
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

interface GeminiCandidatePart {
  text?: string;
}

interface GeminiResponseBody {
  candidates?: Array<{
    content?: {
      parts?: GeminiCandidatePart[];
    };
  }>;
  error?: {
    message?: string;
  };
}

function assertApiKey(apiKey: string): string {
  const trimmed = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (!trimmed) {
    throw new AiMissingApiKeyError();
  }
  return trimmed;
}

function buildEndpoint(model: string): string {
  return `${GEMINI_API_BASE_URL}/${encodeURIComponent(model)}:generateContent`;
}

function stripMarkdownJsonFence(text: string): string {
  const trimmed = text.trim();
  const match = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return match ? match[1].trim() : trimmed;
}

async function callGeminiAndValidate(options: {
  apiKey: string;
  model?: string;
  fetchImpl?: FetchLike;
  parts: Array<Record<string, unknown>>;
}): Promise<StockReceiptDraft> {
  const apiKey = assertApiKey(options.apiKey);
  const model = (options.model?.trim() || DEFAULT_GEMINI_MODEL);
  const fetchFn = options.fetchImpl ?? globalThis.fetch;

  if (typeof fetchFn !== 'function') {
    throw new AiProviderError('No fetch implementation is available in this runtime.');
  }

  const endpoint = buildEndpoint(model);
  const payload = {
    systemInstruction: {
      parts: [{ text: SYSTEM_PROMPT }],
    },
    contents: [
      {
        role: 'user',
        parts: options.parts,
      },
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
    },
  };

  let response: Response;
  try {
    response = await fetchWithTimeout(fetchFn, endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(payload),
    });
  } catch (error) {
    throw new AiProviderError(
      error instanceof Error
        ? `Network error calling Gemini API: ${sanitizeErrorMessage(error.message, [apiKey])}`
        : 'Network error calling Gemini API',
      { cause: error }
    );
  }

  const responseText = await readResponseTextWithLimit(response, MAX_RESPONSE_BYTES, 'Gemini API');
  if (!response.ok) {
    throw new AiProviderError(
      `Gemini API returned HTTP ${response.status}`,
      { status: response.status, providerBody: sanitizeErrorBody(responseText, [apiKey]) }
    );
  }

  let parsedBody: GeminiResponseBody;
  try {
    parsedBody = JSON.parse(responseText) as GeminiResponseBody;
  } catch (error) {
    throw new AiValidationError('Gemini API response envelope was not valid JSON.', {
      rawOutput: sanitizeErrorBody(responseText, [apiKey]),
      cause: error,
    });
  }

  const candidateText = parsedBody.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof candidateText !== 'string' || candidateText.trim().length === 0) {
    throw new AiValidationError('Gemini API returned an empty candidate payload.', {
      rawOutput: sanitizeErrorBody(responseText, [apiKey]),
    });
  }

  const cleanedJson = stripMarkdownJsonFence(candidateText);
  let draftJson: unknown;
  try {
    draftJson = JSON.parse(cleanedJson);
  } catch (error) {
    throw new AiValidationError('AI output was not valid JSON.', {
      rawOutput: sanitizeErrorBody(candidateText, [apiKey]),
      cause: error,
    });
  }

  const validation = StockReceiptDraftSchema.safeParse(draftJson);
  if (!validation.success) {
    throw new AiValidationError('AI output did not match StockReceiptDraftSchema.', {
      issues: validation.error.issues,
      rawOutput: sanitizeErrorBody(candidateText, [apiKey]),
    });
  }

  return validation.data;
}

export async function extractStockFromText(
  options: ExtractStockFromTextOptions
): Promise<StockReceiptDraft> {
  const apiKey = assertApiKey(options.apiKey);
  const text = options.text.trim();
  if (!text) {
    throw new AiValidationError('Input text for stock extraction must not be empty.');
  }
  assertMaxLength(text, MAX_TEXT_INPUT_LENGTH, 'text');

  return callGeminiAndValidate({
    apiKey,
    model: options.model,
    fetchImpl: options.fetchImpl,
    parts: [
      {
        text: `Extract stock entry items from the following text:\n\n${text}`,
      },
    ],
  });
}

export async function extractStockFromImage(
  options: ExtractStockFromImageOptions
): Promise<StockReceiptDraft> {
  const apiKey = assertApiKey(options.apiKey);
  const imageBase64 = options.imageBase64.trim();
  const mimeType = options.mimeType.trim();

  if (!imageBase64) {
    throw new AiValidationError('imageBase64 must not be empty.');
  }
  if (!mimeType) {
    throw new AiValidationError('mimeType must not be empty.');
  }
  assertMaxLength(imageBase64, MAX_IMAGE_BASE64_LENGTH, 'imageBase64');

  const formattedExtra = formatExtraInstructions(options.extraInstructions);
  const prompt = formattedExtra
    ? `Extract stock entry items from this receipt image.\n${formattedExtra}`
    : 'Extract stock entry items from this receipt image.';

  return callGeminiAndValidate({
    apiKey,
    model: options.model,
    fetchImpl: options.fetchImpl,
    parts: [
      { text: prompt },
      {
        inlineData: {
          mimeType,
          data: imageBase64,
        },
      },
    ],
  });
}
