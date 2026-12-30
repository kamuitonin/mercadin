import { describe, expect, it, vi } from 'vitest';
import {
  AiMissingApiKeyError,
  AiProviderError,
  AiValidationError,
  DEFAULT_GEMINI_MODEL,
  extractStockFromImage,
  extractStockFromText,
} from '../src/index.js';

function createGeminiOkResponse(payload: unknown): Response {
  return new Response(
    JSON.stringify({
      candidates: [
        {
          content: {
            parts: [{ text: typeof payload === 'string' ? payload : JSON.stringify(payload) }],
          },
        },
      ],
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }
  );
}

describe('gemini stock extraction', () => {
  it('extracts structured items from text using default gemini-2.5-flash model', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      createGeminiOkResponse({
        supplierName: 'Atacadão Bairro',
        documentDate: '2026-12-20',
        rawNotes: 'Entrega manhã',
        items: [
          {
            rawName: 'Açúcar Cristal 1kg',
            ean: '7891234567890',
            unit: 'un',
            quantity: 24,
            packageCount: 2,
            unitsPerPackage: 12,
            unitCostCents: 380,
            totalCostCents: 9120,
            confidence: 0.96,
            notes: null,
          },
        ],
      })
    );

    const draft = await extractStockFromText({
      apiKey: 'test-api-key',
      text: '2 cx x 12 un Açúcar Cristal 1kg EAN 7891234567890 R$ 3,80/un',
      fetchImpl: fetchMock,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain(`/models/${DEFAULT_GEMINI_MODEL}:generateContent`);
    expect(String(url)).not.toContain('test-api-key');
    expect(String(url)).not.toContain('key=');
    expect((init?.headers as Record<string, string>)['x-goog-api-key']).toBe('test-api-key');

    const sentBody = JSON.parse(String(init?.body));
    expect(sentBody.generationConfig.responseMimeType).toBe('application/json');

    expect(draft.supplierName).toBe('Atacadão Bairro');
    expect(draft.items).toHaveLength(1);
    expect(draft.items[0].rawName).toBe('Açúcar Cristal 1kg');
    expect(draft.items[0].packageCount).toBe(2);
    expect(draft.items[0].unitsPerPackage).toBe(12);
    expect(draft.items[0].unitCostCents).toBe(380);
  });

  it('extracts structured items from image and sends inlineData payload', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      createGeminiOkResponse({
        items: [
          {
            rawName: 'Banana Prata',
            unit: 'kg',
            quantity: 3.5,
            unitCostCents: 650,
          },
        ],
      })
    );

    const draft = await extractStockFromImage({
      apiKey: 'test-api-key',
      imageBase64: 'aGVsbG8=',
      mimeType: 'image/jpeg',
      extraInstructions: 'Ignore handwritten margin notes',
      model: 'gemini-2.5-flash',
      fetchImpl: fetchMock,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    const sentBody = JSON.parse(String(init?.body));
    const parts = sentBody.contents[0].parts;

    expect(parts[0].text).toContain('Ignore handwritten margin notes');
    expect(parts[1]).toEqual({
      inlineData: {
        mimeType: 'image/jpeg',
        data: 'aGVsbG8=',
      },
    });

    expect(draft.items[0]).toMatchObject({
      rawName: 'Banana Prata',
      ean: null,
      unit: 'kg',
      quantity: 3.5,
      unitCostCents: 650,
      totalCostCents: null,
    });
  });

  it('throws AiMissingApiKeyError when API key is missing or whitespace', async () => {
    await expect(
      extractStockFromText({ apiKey: '', text: '10 un Leite Integral' })
    ).rejects.toBeInstanceOf(AiMissingApiKeyError);

    await expect(
      extractStockFromImage({
        apiKey: '   ',
        imageBase64: 'aGVsbG8=',
        mimeType: 'image/png',
      })
    ).rejects.toBeInstanceOf(AiMissingApiKeyError);
  });

  it('throws AiProviderError on non-2xx HTTP responses', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: 'API key invalid' } }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    try {
      await extractStockFromText({
        apiKey: 'bad-key',
        text: '5 un Arroz 5kg',
        fetchImpl: fetchMock,
      });
      expect.unreachable('Expected AiProviderError to be thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(AiProviderError);
      expect((error as AiProviderError).status).toBe(403);
      expect((error as AiProviderError).providerBody).toContain('API key invalid');
    }
  });

  it('throws AiValidationError on malformed JSON output', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      createGeminiOkResponse('{not valid json')
    );

    await expect(
      extractStockFromText({
        apiKey: 'test-api-key',
        text: '5 un Arroz 5kg',
        fetchImpl: fetchMock,
      })
    ).rejects.toBeInstanceOf(AiValidationError);
  });

  it('throws AiValidationError when JSON fails Zod schema validation', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      createGeminiOkResponse({
        items: [
          {
            rawName: 'Café Torrado',
            unit: 'un',
            quantity: -3, // invalid: must be > 0
          },
        ],
      })
    );

    await expect(
      extractStockFromText({
        apiKey: 'test-api-key',
        text: 'Café Torrado',
        fetchImpl: fetchMock,
      })
    ).rejects.toBeInstanceOf(AiValidationError);
  });
});
