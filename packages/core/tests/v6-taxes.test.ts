import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  calculateLineTaxCents,
  createMercadinService,
  formatTaxRateBps,
  MIGRATIONS,
  runMigrations,
  type MercadinService,
} from '../src/index.js';
import { BetterSqlite3Adapter } from '../src/node.js';
import { SqlJsAdapter } from '../src/web.js';

describe('Migration 6 — Product & Sale Taxes', () => {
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

  it('applies Migration 6 cleanly on a fresh SqlJsAdapter database', async () => {
    const webDb = new SqlJsAdapter({ dbName: `v6-fresh-${Math.random().toString(36).slice(2)}` });
    try {
      await runMigrations(webDb);
      const rows = await webDb.query<{ version: number; name: string }>(
        'SELECT version, name FROM schema_migrations ORDER BY version ASC',
      );
      expect(rows.map((r) => r.version)).toEqual([1, 2, 3, 4, 5, 6, 7]);
      expect(rows[5].name).toBe('product_and_sale_taxes');
      expect(rows[6].name).toBe('cash_session_drawer_methods_snapshot');
    } finally {
      await webDb.close();
    }
  });

  it('upgrades a v5 database to v6 backfilling subtotal_cents on existing sales and saved purchases', async () => {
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
      for (const m of MIGRATIONS.filter((x) => x.version <= 5)) {
        await legacyDb.exec(m.sql);
        await legacyDb.execute(
          'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
          [m.version, m.name, '2026-01-01T00:00:00.000Z'],
        );
      }

      const now = '2026-01-01T12:00:00.000Z';
      await legacyDb.execute(
        `INSERT INTO products (id, name, price_cents, cost_cents, stock_milli, unit, created_at, updated_at)
         VALUES ('prod-v5', 'Milk', 500, 300, 10000, 'un', ?, ?)`,
        [now, now],
      );
      await legacyDb.execute(
        `INSERT INTO cash_sessions (id, opening_float_cents, status, opened_at, created_at, updated_at)
         VALUES ('sess-v5', 5000, 'open', ?, ?, ?)`,
        [now, now, now],
      );
      await legacyDb.execute(
        `INSERT INTO sales (id, cash_session_id, total_cents, status, void_reason, created_at, updated_at, deleted_at)
         VALUES ('sale-v5', 'sess-v5', 1500, 'completed', NULL, ?, ?, NULL)`,
        [now, now],
      );
      await legacyDb.execute(
        `INSERT INTO sale_items (id, sale_id, product_id, product_name, unit, qty_milli, unit_price_cents, unit_cost_cents, line_total_cents, created_at, updated_at)
         VALUES ('si-v5', 'sale-v5', 'prod-v5', 'Milk', 'un', 3000, 500, 300, 1500, ?, ?)`,
        [now, now],
      );
      await legacyDb.execute(
        `INSERT INTO saved_purchases (id, total_cents, status, created_at, updated_at)
         VALUES ('sp-v5', 1000, 'draft', ?, ?)`,
        [now, now],
      );

      await runMigrations(legacyDb);

      const upgraded = createMercadinService(legacyDb);
      const product = await upgraded.getProductById('prod-v5');
      expect(product?.isTaxable).toBe(false);
      expect(product?.taxRateBps).toBe(0);

      const sale = await upgraded.getSaleById('sale-v5');
      expect(sale?.subtotalCents).toBe(1500);
      expect(sale?.taxCents).toBe(0);
      expect(sale?.totalCents).toBe(1500);
      expect(sale?.items[0].taxRateBps).toBe(0);
      expect(sale?.items[0].taxCents).toBe(0);

      const draft = await upgraded.getSavedPurchase('sp-v5');
      expect(draft?.subtotalCents).toBe(1000);
      expect(draft?.taxCents).toBe(0);
      expect(draft?.totalCents).toBe(1000);
    } finally {
      await legacyDb.close();
    }
  });

  it('computes and formats tax rates strictly in integer basis points', () => {
    expect(calculateLineTaxCents(1000, true, 1300)).toBe(130);
    expect(calculateLineTaxCents(1000, false, 1300)).toBe(0);
    expect(calculateLineTaxCents(333, true, 825)).toBe(27); // 333 * 825 / 10000 = 27.4725 -> 27
    expect(calculateLineTaxCents(0, true, 1300)).toBe(0);
    expect(formatTaxRateBps(1300, 'en-US')).toBe('13%');
    expect(formatTaxRateBps(825, 'en-US')).toBe('8.25%');
    expect(formatTaxRateBps(825, 'pt-BR')).toBe('8,25%');
  });

  it('creates/updates taxable products and calculates exact taxes on sales (including kg)', async () => {
    const soda = await service.createProduct({
      name: 'Soda Can',
      priceCents: 200,
      costCents: 100,
      stockMilli: 10000,
      unit: 'un',
      isTaxable: true,
      taxRateBps: 1300,
    });
    const cheese = await service.createProduct({
      name: 'Cheese',
      priceCents: 2000,
      costCents: 1200,
      stockMilli: 5000,
      unit: 'kg',
      isTaxable: true,
      taxRateBps: 825,
    });
    const water = await service.createProduct({
      name: 'Water Bottle',
      priceCents: 300,
      costCents: 100,
      stockMilli: 10000,
      unit: 'un',
      isTaxable: false,
      taxRateBps: 1300,
    });

    expect(soda.isTaxable).toBe(true);
    expect(soda.taxRateBps).toBe(1300);
    expect(water.isTaxable).toBe(false);
    expect(water.taxRateBps).toBe(0);

    await expect(
      service.createProduct({
        name: 'Bad Tax',
        priceCents: 100,
        unit: 'un',
        isTaxable: true,
        taxRateBps: 15000,
      }),
    ).rejects.toThrow(/taxRateBps/);

    const session = await service.openCashSession({ openingFloatCents: 5000 });
    // Soda: 2 * 200 = 400; tax 13% = 52
    // Cheese: 0.5 kg * 2000 = 1000; tax 8.25% = 83 (82.5 rounds half-up)
    // Water: 1 * 300 = 300; tax = 0
    // Subtotal = 1700, Tax = 135, Total = 1835
    const result = await service.createSale({
      cashSessionId: session.id,
      items: [
        { productId: soda.id, qtyMilli: 2000 },
        { productId: cheese.id, qtyMilli: 500 },
        { productId: water.id, qtyMilli: 1000 },
      ],
      payments: [{ method: 'card', amountCents: 1835 }],
    });

    expect(result.sale.subtotalCents).toBe(1700);
    expect(result.sale.taxCents).toBe(135);
    expect(result.sale.totalCents).toBe(1835);

    const byProduct = new Map(result.sale.items.map((i) => [i.productId, i]));
    expect(byProduct.get(soda.id)?.taxRateBps).toBe(1300);
    expect(byProduct.get(soda.id)?.taxCents).toBe(52);
    expect(byProduct.get(cheese.id)?.taxRateBps).toBe(825);
    expect(byProduct.get(cheese.id)?.taxCents).toBe(83);
    expect(byProduct.get(water.id)?.taxRateBps).toBe(0);
    expect(byProduct.get(water.id)?.taxCents).toBe(0);

    // Turning tax off clears stored rate
    const updatedSoda = await service.updateProduct(soda.id, { isTaxable: false });
    expect(updatedSoda.isTaxable).toBe(false);
    expect(updatedSoda.taxRateBps).toBe(0);
  });

  it('zeroes tax on loyalty reward items while taxing paid items', async () => {
    const coffee = await service.createProduct({
      name: 'Coffee',
      priceCents: 500,
      costCents: 200,
      stockMilli: 20000,
      unit: 'un',
      isTaxable: true,
      taxRateBps: 1000,
    });
    await service.updateStoreSettings({
      loyaltyConfig: {
        enabled: true,
        spendThresholdCents: 1000,
        expirationDays: null,
        defaultPhoneCountryCode: '1',
        rewardProducts: [{ productId: coffee.id, qtyMilli: 1000 }],
      },
    });
    const customer = await service.createCustomer({ phone: '4165550101', name: 'Sam' });
    await service.adjustCustomerLoyalty({
      customerId: customer.id,
      rewardsDelta: 1,
      reason: 'test grant',
    });

    const session = await service.openCashSession({ openingFloatCents: 0 });
    // 1 paid coffee (500 + 50 tax = 550) + 1 free reward coffee (0 + 0 tax)
    const result = await service.createSale({
      cashSessionId: session.id,
      customerId: customer.id,
      items: [
        { productId: coffee.id, qtyMilli: 1000 },
        { productId: coffee.id, qtyMilli: 1000, isLoyaltyReward: true },
      ],
      payments: [{ method: 'cash', amountCents: 550 }],
    });

    expect(result.sale.subtotalCents).toBe(500);
    expect(result.sale.taxCents).toBe(50);
    expect(result.sale.totalCents).toBe(550);
    const rewardItem = result.sale.items.find((i) => i.isLoyaltyReward);
    expect(rewardItem?.taxRateBps).toBe(0);
    expect(rewardItem?.taxCents).toBe(0);
  });

  it('preserves and recalculates taxes on saved purchases and updateSale', async () => {
    const chips = await service.createProduct({
      name: 'Chips',
      priceCents: 1000,
      costCents: 500,
      stockMilli: 10000,
      unit: 'un',
      isTaxable: true,
      taxRateBps: 1300,
    });

    const draft = await service.createSavedPurchase({
      label: 'Counter 1',
      items: [{ productId: chips.id, qtyMilli: 1000 }],
    });
    expect(draft.subtotalCents).toBe(1000);
    expect(draft.taxCents).toBe(130);
    expect(draft.totalCents).toBe(1130);
    expect(draft.items[0].taxRateBps).toBe(1300);
    expect(draft.items[0].taxCents).toBe(130);

    const updatedDraft = await service.updateSavedPurchase(draft.id, {
      items: [{ productId: chips.id, qtyMilli: 2000 }],
    });
    expect(updatedDraft.subtotalCents).toBe(2000);
    expect(updatedDraft.taxCents).toBe(260);
    expect(updatedDraft.totalCents).toBe(2260);

    const session = await service.openCashSession({ openingFloatCents: 1000 });
    const finalized = await service.finalizeSavedPurchase(updatedDraft.id, {
      cashSessionId: session.id,
      payments: [{ method: 'cash', amountCents: 2260 }],
    });
    expect(finalized.sale.subtotalCents).toBe(2000);
    expect(finalized.sale.taxCents).toBe(260);
    expect(finalized.sale.totalCents).toBe(2260);

    // Edit completed sale to 3 units -> subtotal 3000, tax 390, total 3390
    const edited = await service.updateSale(finalized.sale.id, {
      items: [{ productId: chips.id, qtyMilli: 3000 }],
      payments: [{ method: 'cash', amountCents: 3390 }],
    });
    expect(edited.sale.subtotalCents).toBe(3000);
    expect(edited.sale.taxCents).toBe(390);
    expect(edited.sale.totalCents).toBe(3390);
    expect(edited.sale.items[0].taxCents).toBe(390);

    const afterProduct = await service.getProductById(chips.id);
    expect(afterProduct?.stockMilli).toBe(7000);
  });
});
