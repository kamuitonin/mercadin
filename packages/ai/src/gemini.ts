import { AiMissingApiKeyError, AiProviderError, AiValidationError } from './errors.js';
import { StockReceiptDraftSchema, type StockReceiptDraft } from './schemas.js';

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

function buildEndpoint(model: string, apiKey: string): string {
  return `${GEMINI_API_BASE_URL}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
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

  const endpoint = buildEndpoint(model, apiKey);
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
    response = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch (error) {
    throw new AiProviderError(
      error instanceof Error ? `Network error calling Gemini API: ${error.message}` : 'Network error calling Gemini API',
      { cause: error }
    );
  }

  const responseText = await response.text();
  if (!response.ok) {
    throw new AiProviderError(
      `Gemini API returned HTTP ${response.status}`,
      { status: response.status, providerBody: responseText }
    );
  }

  let parsedBody: GeminiResponseBody;
  try {
    parsedBody = JSON.parse(responseText) as GeminiResponseBody;
  } catch (error) {
    throw new AiValidationError('Gemini API response envelope was not valid JSON.', {
      rawOutput: responseText,
      cause: error,
    });
  }

  const candidateText = parsedBody.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof candidateText !== 'string' || candidateText.trim().length === 0) {
    throw new AiValidationError('Gemini API returned an empty candidate payload.', {
      rawOutput: responseText,
    });
  }

  const cleanedJson = stripMarkdownJsonFence(candidateText);
  let draftJson: unknown;
  try {
    draftJson = JSON.parse(cleanedJson);
  } catch (error) {
    throw new AiValidationError('AI output was not valid JSON.', {
      rawOutput: candidateText,
      cause: error,
    });
  }

  const validation = StockReceiptDraftSchema.safeParse(draftJson);
  if (!validation.success) {
    throw new AiValidationError('AI output did not match StockReceiptDraftSchema.', {
      issues: validation.error.issues,
      rawOutput: candidateText,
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

  const prompt = options.extraInstructions?.trim()
    ? `Extract stock entry items from this receipt image. Extra instructions: ${options.extraInstructions.trim()}`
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
