import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_STORE_SETTINGS,
  MIGRATIONS,
  createMercadinService,
  formatCents,
  formatCentsBRL,
  runMigrations,
  type MercadinService,
} from '../src/index.js';
import { BetterSqlite3Adapter } from '../src/node.js';

describe('@mercadin/core v0.2 upgrades', () => {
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

  it('formatCents formats USD, EUR, BRL and safely falls back on invalid currency/locale', () => {
    expect(formatCents(1234, { currency: 'BRL', locale: 'pt-BR' })).toBe('R$ 12,34');
    expect(formatCentsBRL(1234)).toBe('R$ 12,34');
    expect(formatCents(1234, { currency: 'USD', locale: 'en-US' })).toBe('$12.34');
    expect(formatCents(1234, { currency: 'EUR', locale: 'de-DE' })).toContain('12,34');
    expect(formatCents(1234, { currency: 'EUR', locale: 'de-DE' })).toContain('€');
    // Invalid currency falls back safely to BRL format without throwing
    expect(formatCents(1234, { currency: 'INVALID_CODE', locale: 'pt-BR' })).toBe('R$ 12,34');
  });

  it('persists product imageUrl on create and update', async () => {
    const dataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
    const created = await service.createProduct({
      name: 'Banana Prata',
      priceCents: 890,
      costCents: 500,
      unit: 'kg',
      imageUrl: dataUrl,
    });
    expect(created.imageUrl).toBe(dataUrl);

    const loaded = await service.getProductById(created.id);
    expect(loaded?.imageUrl).toBe(dataUrl);

    const cleared = await service.updateProduct(created.id, { imageUrl: null });
    expect(cleared.imageUrl).toBeNull();
  });

  it('returns DEFAULT_STORE_SETTINGS initially and persists updates via store_settings table', async () => {
    const initial = await service.getStoreSettings();
    expect(initial).toEqual(DEFAULT_STORE_SETTINGS);

    const updated = await service.updateStoreSettings({
      storeName: 'Mercadinho do João',
      storeSubtitle: 'Aberto todo dia',
      logoDataUrl: 'data:image/webp;base64,abc123',
      themeColor: '#2563eb',
      currencyCode: 'USD',
      currencyLocale: 'en-US',
      paymentMethods: [
        ...DEFAULT_STORE_SETTINGS.paymentMethods,
        {
          id: 'vale_alimentacao',
          label: 'Vale-Alimentação',
          enabled: true,
          isCashDrawer: false,
          icon: 'ticket',
        },
        {
          id: 'moeda_local',
          label: 'Moeda Local',
          enabled: true,
          isCashDrawer: true,
          icon: 'wallet',
        },
      ],
    });

    expect(updated.storeName).toBe('Mercadinho do João');
    expect(updated.currencyCode).toBe('USD');
    expect(updated.paymentMethods).toHaveLength(5);

    const reloaded = await service.getStoreSettings();
    expect(reloaded).toEqual(updated);
  });

  it('supports custom payment methods and custom cash-drawer methods in sales, expected cash, and daily summary', async () => {
    await service.updateStoreSettings({
      paymentMethods: [
        ...DEFAULT_STORE_SETTINGS.paymentMethods,
        {
          id: 'vale_alimentacao',
          label: 'Vale-Alimentação',
          enabled: true,
          isCashDrawer: false,
          icon: 'ticket',
        },
        {
          id: 'dinheiro_extra',
          label: 'Dinheiro USD',
          enabled: true,
          isCashDrawer: true,
          icon: 'wallet',
        },
      ],
    });

    const session = await service.openCashSession({ openingFloatCents: 10000 });
    const product = await service.createProduct({
      name: 'Café Especial',
      priceCents: 2000,
      costCents: 1200,
      stockMilli: 10000,
      unit: 'un',
    });

    // Total = 2 * 2000 = 4000 cents
    // Paid with vale_alimentacao (2500) + custom cash-drawer dinheiro_extra (1500, received 2000 -> change 500)
    const { sale } = await service.createSale({
      cashSessionId: session.id,
      items: [{ productId: product.id, qtyMilli: 2000 }],
      payments: [
        { method: 'vale_alimentacao', amountCents: 2500 },
        { method: 'dinheiro_extra', amountCents: 1500, receivedCents: 2000 },
      ],
    });

    const extraPayment = sale.payments.find((p) => p.method === 'dinheiro_extra');
    expect(extraPayment?.changeCents).toBe(500);
    expect(extraPayment?.receivedCents).toBe(2000);

    const valePayment = sale.payments.find((p) => p.method === 'vale_alimentacao');
    expect(valePayment?.amountCents).toBe(2500);
    expect(valePayment?.changeCents).toBe(0);

    // Expected cash = 10000 + 1500 (dinheiro_extra counts toward drawer!) = 11500
    const expected = await service.getCashSessionExpectedCents(session.id);
    expect(expected).toBe(11500);

    const summary = await service.getDailySummary();
    expect(summary.paymentsByMethod).toEqual(
      expect.arrayContaining([
        { method: 'vale_alimentacao', totalCents: 2500, count: 1 },
        { method: 'dinheiro_extra', totalCents: 1500, count: 1 },
      ]),
    );
  });

  it('upgrades a v1 database to v2 preserving existing rows and enabling custom payment methods', async () => {
    const legacyDb = new BetterSqlite3Adapter(':memory:');
    try {
      await legacyDb.init();
      await legacyDb.exec(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version INTEGER PRIMARY KEY,
          name TEXT NOT NULL,
          applied_at TEXT NOT NULL
        );
      `);
      const v1 = MIGRATIONS.find((m) => m.version === 1)!;
      await legacyDb.exec(v1.sql);
      await legacyDb.execute(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
        [v1.version, v1.name, '2026-01-01T00:00:00.000Z'],
      );

      // Seed v1 rows directly
      const now = '2026-01-01T10:00:00.000Z';
      await legacyDb.execute(
        `INSERT INTO products (id, name, price_cents, cost_cents, stock_milli, unit, ean, min_stock_milli, is_favorite, created_at, updated_at, deleted_at)
         VALUES ('prod-v1', 'Arroz V1', 2500, 1800, 5000, 'un', '7890001112223', 1000, 1, ?, ?, NULL)`,
        [now, now],
      );
      await legacyDb.execute(
        `INSERT INTO cash_sessions (id, opening_float_cents, status, opened_at, created_at, updated_at)
         VALUES ('sess-v1', 5000, 'open', ?, ?, ?)`,
        [now, now, now],
      );
      await legacyDb.execute(
        `INSERT INTO sales (id, cash_session_id, total_cents, status, created_at, updated_at)
         VALUES ('sale-v1', 'sess-v1', 2500, 'completed', ?, ?)`,
        [now, now],
      );
      await legacyDb.execute(
        `INSERT INTO sale_payments (id, sale_id, method, amount_cents, received_cents, change_cents, created_at, updated_at)
         VALUES ('pay-v1', 'sale-v1', 'pix', 2500, 2500, 0, ?, ?)`,
        [now, now],
      );

      // Run migrations (should apply only v2)
      await runMigrations(legacyDb);

      const legacyService = createMercadinService(legacyDb);
      const preservedProduct = await legacyService.getProductById('prod-v1');
      expect(preservedProduct?.name).toBe('Arroz V1');
      expect(preservedProduct?.imageUrl).toBeNull();

      const preservedSale = await legacyService.getSaleById('sale-v1');
      expect(preservedSale?.payments).toHaveLength(1);
      expect(preservedSale?.payments[0].method).toBe('pix');

      // Custom payment method now allowed after v2 migration
      await legacyService.updateStoreSettings({
        paymentMethods: [
          ...DEFAULT_STORE_SETTINGS.paymentMethods,
          { id: 'fiado', label: 'Fiado', enabled: true, isCashDrawer: false, icon: 'wallet' },
        ],
      });
      const newSale = await legacyService.createSale({
        cashSessionId: 'sess-v1',
        items: [{ productId: 'prod-v1', qtyMilli: 1000 }],
        payments: [{ method: 'fiado', amountCents: 2500 }],
      });
      expect(newSale.sale.payments[0].method).toBe('fiado');
    } finally {
      await legacyDb.close();
    }
  });
});
