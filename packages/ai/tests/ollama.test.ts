import { describe, expect, it, vi } from 'vitest';
import type { Product } from '@mercadin/core';
import {
  AiProviderError,
  AiValidationError,
  DEFAULT_OLLAMA_BASE_URL,
  DEFAULT_OLLAMA_MODEL,
  checkOllamaConnection,
  createStockEntryDraft,
  extractStockFromImageWithOllama,
  extractStockFromTextWithOllama,
} from '../src/index.js';

function createOllamaChatOkResponse(payload: unknown): Response {
  return new Response(
    JSON.stringify({
      message: {
        role: 'assistant',
        content: typeof payload === 'string' ? payload : JSON.stringify(payload),
      },
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }
  );
}

const catalog: Product[] = [
  {
    id: 'prod-1',
    name: 'Açúcar Cristal 1kg',
    priceCents: 550,
    costCents: 380,
    stockMilli: 10000,
    unit: 'un',
    ean: '7891000000001',
    minStockMilli: 3000,
    isFavorite: true,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    deletedAt: null,
  },
];

describe('ollama stock extraction', () => {
  it('checks Ollama connection and lists models from /api/tags', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          models: [{ name: 'llama3.2:latest' }, { name: 'llava:7b' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const result = await checkOllamaConnection({
      baseUrl: 'http://192.168.1.50:11434/',
      fetchImpl: fetchMock,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe('http://192.168.1.50:11434/api/tags');
    expect(result).toEqual({
      ok: true,
      models: ['llama3.2:latest', 'llava:7b'],
    });
  });

  it('returns ok: false gracefully on network error in checkOllamaConnection', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValueOnce(new Error('ECONNREFUSED'));

    const result = await checkOllamaConnection({
      fetchImpl: fetchMock,
    });

    expect(result.ok).toBe(false);
    expect(result.models).toEqual([]);
    expect(result.error).toContain('ECONNREFUSED');
  });

  it('extracts structured items from text via /api/chat with format json', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      createOllamaChatOkResponse({
        supplierName: 'Mercado Local',
        items: [
          {
            rawName: 'Açúcar Cristal 1kg',
            ean: '7891000000001',
            unit: 'un',
            quantity: 12,
            unitCostCents: 375,
          },
        ],
      })
    );

    const draft = await extractStockFromTextWithOllama({
      text: '12 un Açúcar Cristal 1kg R$ 3,75',
      fetchImpl: fetchMock,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(`${DEFAULT_OLLAMA_BASE_URL}/api/chat`);

    const sentBody = JSON.parse(String(init?.body));
    expect(sentBody.model).toBe(DEFAULT_OLLAMA_MODEL);
    expect(sentBody.stream).toBe(false);
    expect(sentBody.format).toBe('json');
    expect(sentBody.messages[0].role).toBe('system');
    expect(sentBody.messages[1].role).toBe('user');

    expect(draft.supplierName).toBe('Mercado Local');
    expect(draft.items[0].unitCostCents).toBe(375);
  });

  it('extracts structured items from image and sends images: [base64]', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      createOllamaChatOkResponse({
        items: [
          {
            rawName: 'Banana Prata',
            unit: 'kg',
            quantity: 2.5,
            unitCostCents: 600,
          },
        ],
      })
    );

    const draft = await extractStockFromImageWithOllama({
      baseUrl: 'http://localhost:11434/',
      model: 'llava:7b',
      imageBase64: 'aGVsbG8=',
      mimeType: 'image/jpeg',
      extraInstructions: 'Read handwritten kg',
      fetchImpl: fetchMock,
    });

    const [, init] = fetchMock.mock.calls[0];
    const sentBody = JSON.parse(String(init?.body));
    expect(sentBody.model).toBe('llava:7b');
    expect(sentBody.messages[1].content).toContain('Read handwritten kg');
    expect(sentBody.messages[1].images).toEqual(['aGVsbG8=']);
    expect(draft.items[0]).toMatchObject({
      rawName: 'Banana Prata',
      unit: 'kg',
      quantity: 2.5,
    });
  });

  it('throws AiProviderError on HTTP error and AiValidationError on malformed JSON or Zod mismatch', async () => {
    const errFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response('model not found', { status: 404 })
    );
    await expect(
      extractStockFromTextWithOllama({ text: '10 un Leite', fetchImpl: errFetch })
    ).rejects.toBeInstanceOf(AiProviderError);

    const badJsonFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      createOllamaChatOkResponse('not json at all')
    );
    await expect(
      extractStockFromTextWithOllama({ text: '10 un Leite', fetchImpl: badJsonFetch })
    ).rejects.toBeInstanceOf(AiValidationError);

    const badSchemaFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      createOllamaChatOkResponse({
        items: [{ rawName: 'Leite', unit: 'un', quantity: 0 }],
      })
    );
    await expect(
      extractStockFromTextWithOllama({ text: 'Leite', fetchImpl: badSchemaFetch })
    ).rejects.toBeInstanceOf(AiValidationError);
  });

  it('runs createStockEntryDraft with provider ollama without requiring apiKey', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      createOllamaChatOkResponse({
        supplierName: 'Distribuidora Local',
        items: [
          {
            rawName: 'Acucar Cristal',
            unit: 'un',
            quantity: 10,
            unitCostCents: 360,
          },
        ],
      })
    );

    const draft = await createStockEntryDraft({
      provider: 'ollama',
      baseUrl: 'http://localhost:11434',
      model: 'llama3.2',
      input: { kind: 'text', text: '10 un Acucar Cristal R$ 3,60' },
      catalogProducts: catalog,
      fetchImpl: fetchMock,
    });

    expect(draft.provider).toBe('ollama');
    expect(draft.model).toBe('llama3.2');
    expect(draft.requiresHumanReview).toBe(true);
    expect(draft.items[0].matchReason).toBe('name_fuzzy');
    expect(draft.items[0].matchedProduct?.id).toBe('prod-1');
  });
});
