import { describe, expect, it } from 'vitest';
import {
  calculateLineTotalCents,
  calculateWeightedAverageCostCents,
  convertPackageToMilli,
  formatCentsBRL,
  formatQtyMilli,
  generateUuidV7,
} from '../src/index.js';

describe('math & formatting utilities', () => {
  it('calculateLineTotalCents computes integer cents with rounding', () => {
    // 1.000 un @ R$ 5,00 = R$ 5,00
    expect(calculateLineTotalCents(1000, 500)).toBe(500);
    // 2.000 un @ R$ 3,50 = R$ 7,00
    expect(calculateLineTotalCents(2000, 350)).toBe(700);
    // 0.350 kg @ R$ 19,99 = 699.65 -> 700 cents (R$ 7,00)
    expect(calculateLineTotalCents(350, 1999)).toBe(700);
    // 0.333 kg @ R$ 10,00 = 333 cents
    expect(calculateLineTotalCents(333, 1000)).toBe(333);
    // 0.125 kg @ R$ 10,00 = 125 cents
    expect(calculateLineTotalCents(125, 1000)).toBe(125);
    // 0.001 kg @ R$ 500 = 0.5 -> 1 cent
    expect(calculateLineTotalCents(1, 500)).toBe(1);
    // 0 qty = 0 cents
    expect(calculateLineTotalCents(0, 999)).toBe(0);
  });

  it('calculateWeightedAverageCostCents handles positive, zero, and negative stock', () => {
    // Positive stock: 10 un @ R$ 10,00 + 10 un @ R$ 20,00 = R$ 15,00
    expect(calculateWeightedAverageCostCents(10000, 1000, 10000, 2000)).toBe(1500);
    // Positive stock with rounding: 10 un @ R$ 10,00 + 20 un @ R$ 14,00 = (10000+28000)/30 = 1266.67 -> 1267
    expect(calculateWeightedAverageCostCents(10000, 1000, 20000, 1400)).toBe(1267);
    // Zero stock resets to incoming unit cost
    expect(calculateWeightedAverageCostCents(0, 999, 12000, 450)).toBe(450);
    // Negative stock recovery resets to incoming unit cost
    expect(calculateWeightedAverageCostCents(-5000, 999, 10000, 600)).toBe(600);
    // Rejects non-positive incoming quantity
    expect(() => calculateWeightedAverageCostCents(1000, 500, 0, 600)).toThrow();
  });

  it('convertPackageToMilli converts packages accurately', () => {
    expect(convertPackageToMilli(2, 12)).toBe(24000);
    expect(convertPackageToMilli(1, 6)).toBe(6000);
    expect(convertPackageToMilli(3, 0.5)).toBe(1500);
    expect(convertPackageToMilli(5, 1)).toBe(5000);
  });

  it('formatCentsBRL formats values in pt-BR BRL', () => {
    expect(formatCentsBRL(0)).toBe('R$ 0,00');
    expect(formatCentsBRL(50)).toBe('R$ 0,50');
    expect(formatCentsBRL(1234)).toBe('R$ 12,34');
    expect(formatCentsBRL(123456)).toBe('R$ 1.234,56');
    expect(formatCentsBRL(-250)).toBe('-R$ 2,50');
  });

  it('formatQtyMilli formats un and kg quantities', () => {
    expect(formatQtyMilli(2000, 'un')).toBe('2 un');
    expect(formatQtyMilli(1500, 'un')).toBe('1,5 un');
    expect(formatQtyMilli(0, 'un')).toBe('0 un');
    expect(formatQtyMilli(350, 'kg')).toBe('0,350 kg');
    expect(formatQtyMilli(1250, 'kg')).toBe('1,250 kg');
    expect(formatQtyMilli(2000, 'kg')).toBe('2,000 kg');
  });

  it('generateUuidV7 produces valid RFC 9562 UUIDv7 strings in monotonic order', () => {
    const uuidV7Regex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

    const ids: string[] = [];
    for (let i = 0; i < 200; i++) {
      const id = generateUuidV7();
      expect(id).toMatch(uuidV7Regex);
      ids.push(id);
    }

    const unique = new Set(ids);
    expect(unique.size).toBe(ids.length);

    const sorted = [...ids].sort();
    expect(ids).toEqual(sorted);
  });
});
