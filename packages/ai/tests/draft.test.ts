import { describe, expect, it, vi } from 'vitest';
import type { Product } from '@mercadin/core';
import { createStockEntryDraft } from '../src/index.js';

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
  {
    id: 'prod-2',
    name: 'Refrigerante Lata 350ml',
    priceCents: 450,
    costCents: 260,
    stockMilli: 24000,
    unit: 'un',
    ean: '7891000000002',
    minStockMilli: 6000,
    isFavorite: false,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    deletedAt: null,
  },
];

describe('createStockEntryDraft', () => {
  it('orchestrates extraction and catalog matching end-to-end', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      supplierName: 'Distribuidora Central',
                      documentDate: '2026-12-28',
                      items: [
                        {
                          rawName: 'Acucar Cristal',
                          ean: '7891000000001',
                          unit: 'un',
                          quantity: 12,
                          unitCostCents: 390,
                        },
                        {
                          rawName: 'Refri Lata',
                          unit: 'un',
                          quantity: 24,
                          packageCount: 2,
                          unitsPerPackage: 12,
                          unitCostCents: 250,
                        },
                        {
                          rawName: 'Produto Novo Desconhecido',
                          unit: 'un',
                          quantity: 5,
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const draft = await createStockEntryDraft({
      apiKey: 'demo-key',
      input: {
        kind: 'text',
        text: '12 un Acucar Cristal, 2 cx x 12 Refri Lata, 5 un Produto Novo Desconhecido',
      },
      catalogProducts: catalog,
      fetchImpl: fetchMock,
    });

    expect(draft.provider).toBe('gemini');
    expect(draft.source).toBe('text');
    expect(draft.model).toBe('gemini-2.5-flash');
    expect(draft.requiresHumanReview).toBe(true);
    expect(draft.supplierName).toBe('Distribuidora Central');
    expect(draft.items).toHaveLength(3);

    expect(draft.items[0].matchReason).toBe('ean_exact');
    expect(draft.items[0].matchedProduct?.id).toBe('prod-1');
    expect(draft.items[0].confidence).toBe(1.0);

    expect(draft.items[1].matchReason).toBe('name_fuzzy');
    expect(draft.items[1].matchedProduct?.id).toBe('prod-2');

    expect(draft.items[2].matchReason).toBe('unmatched');
    expect(draft.items[2].matchedProduct).toBeNull();
  });
});
