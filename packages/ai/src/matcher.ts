import type { Product } from '@mercadin/core';
import type {
  CatalogMatchSuggestion,
  ExtractedStockItem,
  MatchedStockDraftItem,
} from './schemas.js';

export const DEFAULT_FUZZY_MATCH_THRESHOLD = 0.45;
export const DEFAULT_MAX_SUGGESTIONS = 3;

export interface MatchCatalogOptions {
  threshold?: number;
  maxSuggestions?: number;
}

/**
 * Normalizes text for deterministic Portuguese-friendly catalog matching:
 * strips diacritics/accents, lowercases, replaces punctuation with spaces,
 * and collapses consecutive whitespace.
 */
export function normalizeForMatch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function digitsOnly(value: string): string {
  return value.replace(/\D+/g, '');
}

function tokenize(normalized: string): string[] {
  if (!normalized) return [];
  return normalized.split(' ').filter((token) => token.length > 0);
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);

  for (let j = 0; j <= b.length; j += 1) {
    prev[j] = j;
  }

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) {
      prev[j] = curr[j];
    }
  }

  return prev[b.length];
}

function levenshteinSimilarity(a: string, b: string): number {
  if (!a && !b) return 1;
  if (!a || !b) return 0;
  const maxLen = Math.max(a.length, b.length);
  return 1 - levenshteinDistance(a, b) / maxLen;
}

/**
 * Computes a soft token similarity where exact tokens score 1,
 * prefix matches (e.g. "refri" -> "refrigerante") score proportionally,
 * and typo-tolerant tokens use Levenshtein similarity.
 */
function computeTokenScore(queryToken: string, candidateToken: string): number {
  if (queryToken === candidateToken) return 1;

  if (queryToken.length >= 3 && candidateToken.startsWith(queryToken)) {
    return 0.8 + 0.2 * (queryToken.length / candidateToken.length);
  }
  if (candidateToken.length >= 3 && queryToken.startsWith(candidateToken)) {
    return 0.8 + 0.2 * (candidateToken.length / queryToken.length);
  }

  const sim = levenshteinSimilarity(queryToken, candidateToken);
  return sim >= 0.72 ? sim * 0.95 : 0;
}

function computeNameSimilarity(queryRaw: string, candidateRaw: string): number {
  const queryNorm = normalizeForMatch(queryRaw);
  const candidateNorm = normalizeForMatch(candidateRaw);

  if (!queryNorm || !candidateNorm) return 0;
  if (queryNorm === candidateNorm) return 0.99;

  const queryTokens = tokenize(queryNorm);
  const candidateTokens = tokenize(candidateNorm);

  let matchedSum = 0;
  for (const qt of queryTokens) {
    let bestForToken = 0;
    for (const ct of candidateTokens) {
      const s = computeTokenScore(qt, ct);
      if (s > bestForToken) {
        bestForToken = s;
      }
    }
    matchedSum += bestForToken;
  }

  // Recall-weighted coverage so "Acucar Cristal" matches "Açúcar Cristal 1kg" strongly
  const queryCoverage = matchedSum / queryTokens.length;

  let reverseSum = 0;
  for (const ct of candidateTokens) {
    let bestForToken = 0;
    for (const qt of queryTokens) {
      const s = computeTokenScore(ct, qt);
      if (s > bestForToken) {
        bestForToken = s;
      }
    }
    reverseSum += bestForToken;
  }
  const candidateCoverage = reverseSum / candidateTokens.length;

  const tokenF1 =
    queryCoverage + candidateCoverage > 0
      ? (2 * queryCoverage * candidateCoverage) / (queryCoverage + candidateCoverage)
      : 0;

  const fullStringSim = levenshteinSimilarity(queryNorm, candidateNorm);

  // Substring bonus when the entire normalized query appears inside the candidate name
  const substringBonus =
    candidateNorm.includes(queryNorm) && queryNorm.length >= 4 ? 0.12 : 0;

  const combined =
    0.55 * queryCoverage + 0.25 * tokenF1 + 0.2 * fullStringSim + substringBonus;

  return Math.min(0.98, Math.round(combined * 1000) / 1000);
}

function isExactEanMatch(extractedEan: string, productEan: string): boolean {
  const a = extractedEan.trim();
  const b = productEan.trim();
  if (!a || !b) return false;
  if (a === b) return true;

  const aDigits = digitsOnly(a);
  const bDigits = digitsOnly(b);
  return aDigits.length > 0 && aDigits === bDigits;
}

/**
 * Matches extracted receipt/text items to active catalog products deterministically.
 * Soft-deleted products (`deletedAt !== null`) are always ignored.
 */
export function matchExtractedItemsToCatalog(
  extractedItems: ExtractedStockItem[],
  catalogProducts: Product[],
  options: MatchCatalogOptions = {}
): MatchedStockDraftItem[] {
  const threshold = options.threshold ?? DEFAULT_FUZZY_MATCH_THRESHOLD;
  const maxSuggestions = options.maxSuggestions ?? DEFAULT_MAX_SUGGESTIONS;

  const activeProducts = catalogProducts.filter((product) => product.deletedAt === null);

  return extractedItems.map((extracted): MatchedStockDraftItem => {
    // 1. Exact EAN match takes top precedence
    if (extracted.ean && extracted.ean.trim().length > 0) {
      const eanMatches = activeProducts.filter(
        (product) => product.ean !== null && isExactEanMatch(extracted.ean!, product.ean)
      );

      if (eanMatches.length > 0) {
        const bestProduct = eanMatches[0];
        const suggestions: CatalogMatchSuggestion[] = eanMatches
          .slice(0, maxSuggestions)
          .map((product) => ({
            product,
            score: 1.0,
            reason: 'ean_exact' as const,
          }));

        return {
          extracted,
          matchedProduct: bestProduct,
          matchReason: 'ean_exact',
          confidence: 1.0,
          suggestions,
        };
      }
    }

    // 2. Deterministic fuzzy name matching (accent-insensitive + token + Levenshtein)
    const scored: CatalogMatchSuggestion[] = activeProducts
      .map((product) => ({
        product,
        score: computeNameSimilarity(extracted.rawName, product.name),
        reason: 'name_fuzzy' as const,
      }))
      .filter((entry) => entry.score >= threshold)
      .sort((a, b) => b.score - a.score);

    const suggestions = scored.slice(0, maxSuggestions);
    const best = suggestions[0];

    if (best) {
      return {
        extracted,
        matchedProduct: best.product,
        matchReason: 'name_fuzzy',
        confidence: best.score,
        suggestions,
      };
    }

    return {
      extracted,
      matchedProduct: null,
      matchReason: 'unmatched',
      confidence: 0,
      suggestions: [],
    };
  });
}
