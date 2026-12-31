import type { Product } from '@mercadin/core';
import { describe, expect, it, vi } from 'vitest';
import {
  AiProviderError,
  AiValidationError,
  createStockEntryDraft,
  DEFAULT_AI_PROXY_URL,
  extractStockViaProxy,
} from '../src/index.js';

const sampleProduct: Product = {
  id: 'prod-1',
  name: 'Arroz Branco 5kg',
  ean: '7891234567890',
  sku: 'ARZ5',
  unit: 'un',
  priceCents: 2990,
  costCents: 2100,
  stockMilli: 10000,
  minStockMilli: 2000,
  isFavorite: false,
  imageUrl: null,
  isTaxable: true,
  taxRateBps: 0,
  deletedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const validDraft = {
  supplierName: 'Atacado Central',
  documentDate: '2026-12-31',
  rawNotes: null,
  items: [
    {
      rawName: 'Arroz Branco 5kg',
      ean: '7891234567890',
      unit: 'un',
      quantity: 10,
      packageCount: null,
      unitsPerPackage: null,
      unitCostCents: 2050,
      totalCostCents: 20500,
      confidence: 0.95,
      notes: null,
    },
  ],
};

describe('extractStockViaProxy', () => {
  it('posts text input to the proxy and validates the returned draft', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          provider: 'proxy',
          model: 'gemini-2.5-flash-lite',
          draft: validDraft,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const result = await extractStockViaProxy({
      input: { kind: 'text', text: '10x Arroz Branco 5kg R$ 20,50' },
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      DEFAULT_AI_PROXY_URL,
      expect.objectContaining({ method: 'POST' })
    );
    expect(result.model).toBe('gemini-2.5-flash-lite');
    expect(result.draft.items).toHaveLength(1);
  });

  it('posts image input to a custom proxy URL', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          model: 'gemini-2.5-flash',
          draft: validDraft,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const result = await extractStockViaProxy({
      proxyUrl: 'https://api.example.local/api/v1/ai/extract',
      input: { kind: 'image', imageBase64: 'YWJj', mimeType: 'image/jpeg' },
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.example.local/api/v1/ai/extract',
      expect.objectContaining({ method: 'POST' })
    );
    expect(result.model).toBe('gemini-2.5-flash');
  });

  it('throws AiProviderError on non-2xx HTTP status', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'Disabled' }), { status: 503 })
    );

    await expect(
      extractStockViaProxy({
        input: { kind: 'text', text: 'nota' },
        fetchImpl: fetchMock as unknown as typeof fetch,
      })
    ).rejects.toBeInstanceOf(AiProviderError);
  });

  it('throws AiValidationError on invalid draft schema', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ draft: { items: [] } }), { status: 200 })
    );

    await expect(
      extractStockViaProxy({
        input: { kind: 'text', text: 'nota' },
        fetchImpl: fetchMock as unknown as typeof fetch,
      })
    ).rejects.toBeInstanceOf(AiValidationError);
  });
});

describe('createStockEntryDraft with proxy and fallback', () => {
  it('returns matched draft with requiresHumanReview: true via proxy', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          model: 'gemini-2.5-flash-lite',
          draft: validDraft,
        }),
        { status: 200 }
      )
    );

    const draft = await createStockEntryDraft({
      provider: 'proxy',
      input: { kind: 'text', text: '10x Arroz Branco 5kg' },
      catalogProducts: [sampleProduct],
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(draft.provider).toBe('proxy');
    expect(draft.model).toBe('gemini-2.5-flash-lite');
    expect(draft.requiresHumanReview).toBe(true);
    expect(draft.items[0]?.matchedProduct?.id).toBe('prod-1');
    expect(draft.items[0]?.matchReason).toBe('ean_exact');
  });

  it('falls back to BYOK Gemini when proxy returns 503', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Down' }), { status: 503 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: JSON.stringify(validDraft) }] } }],
          }),
          { status: 200 }
        )
      );

    const draft = await createStockEntryDraft({
      provider: 'proxy',
      input: { kind: 'text', text: '10x Arroz Branco 5kg' },
      catalogProducts: [sampleProduct],
      fallback: { provider: 'gemini', apiKey: 'test-gemini-key-123' },
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(draft.provider).toBe('gemini');
    expect(draft.requiresHumanReview).toBe(true);
  });

  it('falls back to Ollama when proxy fails', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            message: { content: JSON.stringify(validDraft) },
          }),
          { status: 200 }
        )
      );

    const draft = await createStockEntryDraft({
      provider: 'proxy',
      input: { kind: 'text', text: '10x Arroz Branco 5kg' },
      catalogProducts: [sampleProduct],
      fallback: { provider: 'ollama', baseUrl: 'http://127.0.0.1:11434', model: 'llama3.2' },
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(draft.provider).toBe('ollama');
    expect(draft.model).toBe('llama3.2');
    expect(draft.requiresHumanReview).toBe(true);
  });
});
