import { describe, expect, it } from 'vitest';
import type { Product } from '@mercadin/core';
import {
  matchExtractedItemsToCatalog,
  type ExtractedStockItem,
} from '../src/index.js';

function makeProduct(overrides: Partial<Product> & Pick<Product, 'id' | 'name'>): Product {
  return {
    id: overrides.id,
    name: overrides.name,
    priceCents: overrides.priceCents ?? 1000,
    costCents: overrides.costCents ?? 700,
    stockMilli: overrides.stockMilli ?? 10000,
    unit: overrides.unit ?? 'un',
    ean: overrides.ean ?? null,
    minStockMilli: overrides.minStockMilli ?? 2000,
    isFavorite: overrides.isFavorite ?? false,
    createdAt: overrides.createdAt ?? '2026-12-01T10:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-12-01T10:00:00.000Z',
    deletedAt: overrides.deletedAt ?? null,
  };
}

function makeExtracted(
  overrides: Partial<ExtractedStockItem> & Pick<ExtractedStockItem, 'rawName'>
): ExtractedStockItem {
  return {
    rawName: overrides.rawName,
    ean: overrides.ean ?? null,
    unit: overrides.unit ?? 'un',
    quantity: overrides.quantity ?? 1,
    packageCount: overrides.packageCount ?? null,
    unitsPerPackage: overrides.unitsPerPackage ?? null,
    unitCostCents: overrides.unitCostCents ?? null,
    totalCostCents: overrides.totalCostCents ?? null,
    confidence: overrides.confidence ?? null,
    notes: overrides.notes ?? null,
  };
}

describe('matchExtractedItemsToCatalog', () => {
  const catalog: Product[] = [
    makeProduct({ id: 'p-sugar', name: 'Açúcar Cristal 1kg', ean: '7891111111111' }),
    makeProduct({ id: 'p-sugar-del', name: 'Açúcar Cristal Antigo', ean: '7891111111111', deletedAt: '2026-12-10T00:00:00.000Z' }),
    makeProduct({ id: 'p-soda', name: 'Refrigerante Lata 350ml', ean: '7892222222222' }),
    makeProduct({ id: 'p-rice', name: 'Arroz Branco Tipo 1 5kg', ean: '7893333333333' }),
    makeProduct({ id: 'p-beans', name: 'Feijão Carioca 1kg', ean: '7894444444444' }),
    makeProduct({ id: 'p-deleted', name: 'Café Especial Deletado', ean: '7899999999999', deletedAt: '2026-12-15T00:00:00.000Z' }),
  ];

  it('matches exact EAN with confidence 1.0 and ignores soft-deleted products', () => {
    const results = matchExtractedItemsToCatalog(
      [
        makeExtracted({ rawName: 'Acucar qq coisa', ean: '789-1111111111' }),
        makeExtracted({ rawName: 'Cafe Especial', ean: '7899999999999' }),
      ],
      catalog
    );

    expect(results[0].matchReason).toBe('ean_exact');
    expect(results[0].confidence).toBe(1.0);
    expect(results[0].matchedProduct?.id).toBe('p-sugar');
    expect(results[0].suggestions).toHaveLength(1);

    // Deleted EAN must NOT match
    expect(results[1].matchReason).toBe('unmatched');
    expect(results[1].matchedProduct).toBeNull();
  });

  it('matches Portuguese names with missing accents, abbreviations, and typos', () => {
    const results = matchExtractedItemsToCatalog(
      [
        makeExtracted({ rawName: 'Acucar Cristal' }),
        makeExtracted({ rawName: 'Refri Lata' }),
        makeExtracted({ rawName: 'Fejao Carioca' }),
      ],
      catalog
    );

    expect(results[0].matchReason).toBe('name_fuzzy');
    expect(results[0].matchedProduct?.id).toBe('p-sugar');
    expect(results[0].confidence).toBeGreaterThan(0.5);

    expect(results[1].matchReason).toBe('name_fuzzy');
    expect(results[1].matchedProduct?.id).toBe('p-soda');

    expect(results[2].matchReason).toBe('name_fuzzy');
    expect(results[2].matchedProduct?.id).toBe('p-beans');
  });

  it('returns null matchedProduct and empty suggestions for unmatched items', () => {
    const results = matchExtractedItemsToCatalog(
      [makeExtracted({ rawName: 'Detergente Automotivo Industrial 20L' })],
      catalog
    );

    expect(results[0].matchReason).toBe('unmatched');
    expect(results[0].matchedProduct).toBeNull();
    expect(results[0].confidence).toBe(0);
    expect(results[0].suggestions).toEqual([]);
  });

  it('caps fuzzy suggestions at 3 by default', () => {
    const manySimilar: Product[] = [
      makeProduct({ id: '1', name: 'Sabonete Lavanda 90g' }),
      makeProduct({ id: '2', name: 'Sabonete Rosas 90g' }),
      makeProduct({ id: '3', name: 'Sabonete Erva Doce 90g' }),
      makeProduct({ id: '4', name: 'Sabonete Camomila 90g' }),
    ];

    const [result] = matchExtractedItemsToCatalog(
      [makeExtracted({ rawName: 'Sabonete 90g' })],
      manySimilar
    );

    expect(result.matchReason).toBe('name_fuzzy');
    expect(result.suggestions.length).toBeLessThanOrEqual(3);
  });
});
