import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_STORE_SETTINGS,
  createMercadinService,
  formatCents,
  runMigrations,
  type MercadinService,
} from '../src/index.js';
import { BetterSqlite3Adapter } from '../src/node.js';
import { SqlJsAdapter, deleteSqlJsDatabase } from '../src/web.js';

describe('@mercadin/core v0.3 upgrades', () => {
  let db: BetterSqlite3Adapter;
  let service: MercadinService;

  beforeEach(async () => {
    db = new BetterSqlite3Adapter(':memory:');
    await runMigrations(db);
    service = createMercadinService(db);
  });

  afterEach(async () => {
    await db.close();
  });

  it('formatCents supports CAD (en-CA) and custom symbol overrides including negative values', () => {
    expect(formatCents(1250, { currency: 'CAD', locale: 'en-CA' })).toContain('12.50');
    expect(formatCents(1250, { currency: 'CAD', locale: 'en-CA', symbol: 'CA$' })).toBe('CA$ 12.50');
    expect(formatCents(1250, { currency: 'CAD', locale: 'en-CA', symbol: 'C$' })).toBe('C$ 12.50');
    expect(formatCents(1250, { currency: 'CAD', locale: 'en-CA', symbol: '$' })).toBe('$ 12.50');
    expect(formatCents(-1250, { currency: 'CAD', locale: 'en-CA', symbol: 'CA$' })).toBe('-CA$ 12.50');
    expect(formatCents(1250, { currency: 'BRL', locale: 'pt-BR', symbol: 'R$' })).toBe('R$ 12,50');
    // Empty/whitespace symbol falls back to Intl currency formatting
    expect(formatCents(1250, { currency: 'BRL', locale: 'pt-BR', symbol: '   ' })).toBe('R$ 12,50');
  });

  it('persists currencySymbol and language in store_settings', async () => {
    const initial = await service.getStoreSettings();
    expect(initial.currencySymbol).toBeNull();
    expect(initial.language).toBe('pt');
    expect(initial).toEqual(DEFAULT_STORE_SETTINGS);

    const updated = await service.updateStoreSettings({
      currencyCode: 'CAD',
      currencyLocale: 'en-CA',
      currencySymbol: 'CA$',
      language: 'en',
    });
    expect(updated.currencyCode).toBe('CAD');
    expect(updated.currencyLocale).toBe('en-CA');
    expect(updated.currencySymbol).toBe('CA$');
    expect(updated.language).toBe('en');

    const reloaded = await service.getStoreSettings();
    expect(reloaded.currencySymbol).toBe('CA$');
    expect(reloaded.language).toBe('en');

    // Clearing custom symbol resets to null
    const cleared = await service.updateStoreSettings({ currencySymbol: '   ' });
    expect(cleared.currencySymbol).toBeNull();
  });

  it('remains backwards-compatible with v0.2 store_settings JSON lacking currencySymbol and language', async () => {
    const legacyV2Json = JSON.stringify({
      storeName: 'Mercadinho V2',
      storeSubtitle: 'Sub',
      logoDataUrl: null,
      themeColor: 'blue',
      currencyCode: 'USD',
      currencyLocale: 'en-US',
      paymentMethods: DEFAULT_STORE_SETTINGS.paymentMethods,
    });
    await db.execute(
      `INSERT INTO store_settings (key, value_json, updated_at) VALUES ('store_config', ?, ?)`,
      [legacyV2Json, new Date().toISOString()],
    );

    const settings = await service.getStoreSettings();
    expect(settings.storeName).toBe('Mercadinho V2');
    expect(settings.currencyCode).toBe('USD');
    expect(settings.currencySymbol).toBeNull();
    expect(settings.language).toBe('pt');
  });

  it('deleteSqlJsDatabase resolves cleanly when indexedDB is unavailable (Node env)', async () => {
    await expect(deleteSqlJsDatabase('mercadin-pos-sim-v1')).resolves.toBeUndefined();
  });

  it('SqlJsAdapter accepts wasmBinary option and deleteSqlJsDatabase catches synchronous IDB errors', async () => {
    const adapter = new SqlJsAdapter({
      dbName: 'mercadin-test-standalone',
      wasmBinary: new Uint8Array([0, 97, 115, 109]),
    });
    expect(adapter).toBeDefined();

    const originalIndexedDb = globalThis.indexedDB;
    try {
      Object.defineProperty(globalThis, 'indexedDB', {
        configurable: true,
        value: {
          deleteDatabase: () => {
            throw new Error('SecurityError: IDB blocked on file://');
          },
        },
      });
      await expect(deleteSqlJsDatabase('mercadin-test-standalone')).resolves.toBeUndefined();
    } finally {
      Object.defineProperty(globalThis, 'indexedDB', {
        configurable: true,
        value: originalIndexedDb,
      });
    }
  });
});
