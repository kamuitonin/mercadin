import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  MIGRATIONS,
  createMercadinService,
  runMigrations,
  type DbAdapter,
  type MercadinService,
} from '../src/index.js';
import { BetterSqlite3Adapter } from '../src/node.js';

describe('@mercadin/core SKU & bulkImportProducts', () => {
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

  it('adds migration v3 (add_product_sku) and upgrades a v2 database preserving existing products', async () => {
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
      for (const m of MIGRATIONS.filter((x) => x.version <= 2)) {
        await legacyDb.exec(m.sql);
        await legacyDb.execute(
          'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
          [m.version, m.name, '2026-01-01T00:00:00.000Z'],
        );
      }

      const now = '2026-01-01T10:00:00.000Z';
      await legacyDb.execute(
        `INSERT INTO products (id, name, price_cents, cost_cents, stock_milli, unit, ean, min_stock_milli, is_favorite, image_url, created_at, updated_at, deleted_at)
         VALUES ('prod-v2', 'Café V2', 1800, 1100, 4000, 'un', '7890001112223', 1000, 0, NULL, ?, ?, NULL)`,
        [now, now],
      );

      await runMigrations(legacyDb);

      const migrations = await legacyDb.query<{ version: number; name: string }>(
        'SELECT version, name FROM schema_migrations ORDER BY version ASC',
      );
      expect(migrations.map((m) => m.version)).toEqual([1, 2, 3, 4, 5, 6, 7]);
      expect(migrations[2].name).toBe('add_product_sku');
      expect(migrations[3].name).toBe('saved_purchases_sale_review_dispatch');
      expect(migrations[4].name).toBe('loyalty_customers_and_rewards');
      expect(migrations[5].name).toBe('product_and_sale_taxes');
      expect(migrations[6].name).toBe('cash_session_drawer_methods_snapshot');

      const indexes = await legacyDb.query<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_products_sku'",
      );
      expect(indexes).toHaveLength(1);

      const legacyService = createMercadinService(legacyDb);
      const preserved = await legacyService.getProductById('prod-v2');
      expect(preserved?.name).toBe('Café V2');
      expect(preserved?.sku).toBeNull();
    } finally {
      await legacyDb.close();
    }
  });

  it('normalizes SKU on create/update, supports case-insensitive getProductBySku, and searches by SKU', async () => {
    const p1 = await service.createProduct({
      name: 'Camiseta Preta M',
      priceCents: 5990,
      costCents: 2500,
      unit: 'un',
      sku: '  CAM-PRETA-M  ',
    });
    expect(p1.sku).toBe('CAM-PRETA-M');

    const p2 = await service.createProduct({
      name: 'Boné Azul',
      priceCents: 3990,
      unit: 'un',
      sku: '   ',
    });
    expect(p2.sku).toBeNull();

    // Case-insensitive lookup
    const found = await service.getProductBySku('cam-preta-m');
    expect(found?.id).toBe(p1.id);
    expect(await service.getProductBySku('   ')).toBeNull();

    // Search matches SKU
    const searched = await service.listProducts({ search: 'preta-m' });
    expect(searched.map((p) => p.id)).toEqual([p1.id]);

    // Update SKU and preserve when omitted
    const updatedName = await service.updateProduct(p1.id, { name: 'Camiseta Preta M (2026)' });
    expect(updatedName.sku).toBe('CAM-PRETA-M');

    const updatedSku = await service.updateProduct(p1.id, { sku: '  NEW-SKU-1  ' });
    expect(updatedSku.sku).toBe('NEW-SKU-1');
    expect(await service.getProductBySku('cam-preta-m')).toBeNull();
    expect((await service.getProductBySku('new-sku-1'))?.id).toBe(p1.id);

    // Soft-deleted products are ignored by getProductBySku
    await service.softDeleteProduct(p1.id);
    expect(await service.getProductBySku('NEW-SKU-1')).toBeNull();

    // Clearing SKU on active product via empty string
    await service.updateProduct(p2.id, { sku: 'BONE-1' });
    const cleared = await service.updateProduct(p2.id, { sku: '' });
    expect(cleared.sku).toBeNull();
  });

  it('executes bulkImportProducts in a single db.transaction call', async () => {
    let txCalls = 0;
    const wrappedDb: DbAdapter = {
      init: () => db.init(),
      exec: (sql) => db.exec(sql),
      execute: (sql, params) => db.execute(sql, params),
      query: (sql, params) => db.query(sql, params),
      queryOne: (sql, params) => db.queryOne(sql, params),
      close: () => db.close(),
      transaction: (fn) => {
        txCalls += 1;
        return db.transaction(fn);
      },
    };
    const wrappedService = createMercadinService(wrappedDb);

    const res = await wrappedService.bulkImportProducts({
      conflictPolicy: 'upsert',
      rows: [
        { name: 'Item 1', sku: 'SKU-1', priceCents: 1000, stockMilli: 1000 },
        { name: 'Item 2', sku: 'SKU-2', priceCents: 2000, stockMilli: 2000 },
        { name: 'Item 3', sku: 'SKU-3', priceCents: 3000, stockMilli: 3000 },
      ],
    });

    expect(txCalls).toBe(1);
    expect(res).toEqual({ created: 3, updated: 0, skipped: 0, errors: [] });
  });

  it('applies skip, update, and upsert conflict policies and matches sku -> ean -> exact name', async () => {
    const bySku = await service.createProduct({
      name: 'Produto Original SKU',
      sku: 'ABC-123',
      ean: '7890000000001',
      priceCents: 1000,
      costCents: 500,
      stockMilli: 2000,
      unit: 'un',
      imageUrl: 'https://example.com/sku.png',
    });
    const byEan = await service.createProduct({
      name: 'Produto Original EAN',
      ean: '7890000000002',
      priceCents: 1500,
      costCents: 700,
      stockMilli: 3000,
      unit: 'un',
    });
    const byName = await service.createProduct({
      name: 'Produto Original Nome',
      priceCents: 2000,
      costCents: 900,
      stockMilli: 1000,
      unit: 'kg',
    });

    // Policy: skip
    const skipRes = await service.bulkImportProducts({
      conflictPolicy: 'skip',
      rows: [
        { name: 'Alterado SKU', sku: 'abc-123', priceCents: 9999, stockMilli: 9000 },
        { name: 'Alterado EAN', ean: '7890000000002', priceCents: 8888 },
        { name: 'produto original nome', priceCents: 7777 },
        { name: 'Novo Skip', sku: 'NEW-SKIP', priceCents: 500, stockMilli: 1000 },
      ],
    });
    expect(skipRes).toEqual({ created: 1, updated: 0, skipped: 3, errors: [] });
    expect((await service.getProductById(bySku.id))?.priceCents).toBe(1000);
    expect((await service.getProductById(byEan.id))?.priceCents).toBe(1500);
    expect((await service.getProductById(byName.id))?.priceCents).toBe(2000);
    expect((await service.getProductBySku('NEW-SKIP'))?.priceCents).toBe(500);

    // Policy: update (ignores unmatched new rows)
    const updateRes = await service.bulkImportProducts({
      conflictPolicy: 'update',
      rows: [
        { name: 'Produto Atualizado SKU', sku: 'abc-123', priceCents: 1200 },
        { name: 'Produto Atualizado EAN', ean: '7890000000002', priceCents: 1700, stockMilli: 5000 },
        { name: 'Ignorado Update', sku: 'NEVER-CREATED', priceCents: 3333 },
      ],
    });
    expect(updateRes).toEqual({ created: 0, updated: 2, skipped: 1, errors: [] });
    expect(await service.getProductBySku('NEVER-CREATED')).toBeNull();
    const loadedSku = await service.getProductById(bySku.id);
    expect(loadedSku?.priceCents).toBe(1200);
    expect(loadedSku?.costCents).toBe(500); // preserved when omitted
    expect(loadedSku?.ean).toBe('7890000000001'); // preserved when omitted
    expect(loadedSku?.imageUrl).toBe('https://example.com/sku.png'); // preserved when omitted
    expect(loadedSku?.stockMilli).toBe(2000); // unchanged when omitted

    // Policy: upsert
    const upsertRes = await service.bulkImportProducts({
      conflictPolicy: 'upsert',
      rows: [
        { name: 'produto original nome', priceCents: 2500, stockMilli: 400 },
        { name: 'Novo Upsert', sku: 'NEW-UPSERT', priceCents: 4500, costCents: 2000, stockMilli: 3000 },
      ],
    });
    expect(upsertRes).toEqual({ created: 1, updated: 1, skipped: 0, errors: [] });
    expect((await service.getProductById(byName.id))?.priceCents).toBe(2500);
    expect((await service.getProductById(byName.id))?.unit).toBe('kg'); // preserved
    expect((await service.getProductBySku('NEW-UPSERT'))?.stockMilli).toBe(3000);
  });

  it('writes auditable stock_ledger entries for opening stock and stock deltas', async () => {
    const existing = await service.createProduct({
      name: 'Arroz 5kg',
      sku: 'ARR-5KG',
      priceCents: 2800,
      costCents: 1900,
      stockMilli: 5000,
      unit: 'un',
    });
    const unchanged = await service.createProduct({
      name: 'Feijão 1kg',
      sku: 'FEJ-1KG',
      priceCents: 900,
      costCents: 600,
      stockMilli: 3000,
      unit: 'un',
    });

    // Default reason ('Importação CSV')
    await service.bulkImportProducts({
      conflictPolicy: 'upsert',
      rows: [
        { name: 'Azeite 500ml', sku: 'AZE-500', priceCents: 3500, costCents: 2200, stockMilli: 4000 },
        { name: 'Sal 1kg', sku: 'SAL-1KG', priceCents: 300, costCents: 150, stockMilli: 0 },
        { name: 'Arroz 5kg', sku: 'ARR-5KG', priceCents: 2900, stockMilli: 8000 }, // +3000 delta
        { name: 'Feijão 1kg', sku: 'FEJ-1KG', priceCents: 950, stockMilli: 3000 }, // 0 delta
      ],
    });

    const azeite = await service.getProductBySku('AZE-500');
    const sal = await service.getProductBySku('SAL-1KG');

    const azeiteLedger = await service.listStockLedger({ productId: azeite!.id });
    expect(azeiteLedger).toHaveLength(1);
    expect(azeiteLedger[0]).toMatchObject({
      type: 'entrada_compra',
      qtyMilli: 4000,
      unitCostCents: 2200,
      reason: 'Importação CSV',
    });

    const salLedger = await service.listStockLedger({ productId: sal!.id });
    expect(salLedger).toHaveLength(0);

    const arrozLedger = await service.listStockLedger({ productId: existing.id });
    expect(arrozLedger).toHaveLength(1);
    expect(arrozLedger[0]).toMatchObject({
      type: 'ajuste_manual',
      qtyMilli: 3000,
      unitCostCents: 1900,
      reason: 'Importação CSV',
    });

    const feijaoLedger = await service.listStockLedger({ productId: unchanged.id });
    expect(feijaoLedger).toHaveLength(0);

    // Custom reason + negative delta
    await service.bulkImportProducts({
      conflictPolicy: 'update',
      reason: 'Planilha Shopify #42',
      rows: [{ name: 'Arroz 5kg', sku: 'ARR-5KG', priceCents: 2900, stockMilli: 6500 }],
    });

    const arrozLedgerAfter = await service.listStockLedger({ productId: existing.id });
    expect(arrozLedgerAfter).toHaveLength(2);
    expect(arrozLedgerAfter.some((e) => e.qtyMilli === -1500 && e.type === 'ajuste_manual' && e.reason === 'Planilha Shopify #42')).toBe(true);
    expect((await service.getProductById(existing.id))?.stockMilli).toBe(6500);
  });

  it('validates integer precision and collects per-row errors without aborting valid rows', async () => {
    const res = await service.bulkImportProducts({
      conflictPolicy: 'upsert',
      rows: [
        { name: '   ', priceCents: 1000 }, // 0: empty name
        { name: 'Float Price', priceCents: 12.5 }, // 1: non-integer price
        { name: 'Neg Price', priceCents: -100 }, // 2: negative price
        { name: 'Float Cost', priceCents: 1000, costCents: 5.5 }, // 3: non-integer cost
        { name: 'Neg Cost', priceCents: 1000, costCents: -1 }, // 4: negative cost
        { name: 'Float Stock', priceCents: 1000, stockMilli: 1.5 }, // 5: non-integer stock
        { name: 'Float MinStock', priceCents: 1000, minStockMilli: 2.2 }, // 6: non-integer minStock
        { name: 'Bad Unit', priceCents: 1000, unit: 'litro' as 'un' }, // 7: invalid unit
        { name: 'Produto Válido', sku: 'VAL-1', priceCents: 1990, costCents: 990, stockMilli: 2000 }, // 8: valid
      ],
    });

    expect(res.created).toBe(1);
    expect(res.updated).toBe(0);
    expect(res.skipped).toBe(0);
    expect(res.errors.map((e) => e.rowIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect((await service.getProductBySku('VAL-1'))?.priceCents).toBe(1990);
  });

  it('updates in-transaction lookup maps for duplicate rows within the same batch', async () => {
    // Under upsert: row 0 creates with stock 5000, row 1 matches row 0 (case-insensitive SKU) and adjusts stock to 3000 (delta -2000)
    const upsertRes = await service.bulkImportProducts({
      conflictPolicy: 'upsert',
      reason: 'Batch dup test',
      rows: [
        { name: 'Camisa Polo', sku: 'POLO-P', priceCents: 5000, costCents: 2000, stockMilli: 5000 },
        { name: 'Camisa Polo', sku: 'polo-p', priceCents: 5500, stockMilli: 3000 },
      ],
    });
    expect(upsertRes).toEqual({ created: 1, updated: 1, skipped: 0, errors: [] });
    const polo = await service.getProductBySku('POLO-P');
    expect(polo?.priceCents).toBe(5500);
    expect(polo?.stockMilli).toBe(3000);

    const ledger = await service.listStockLedger({ productId: polo!.id });
    expect(ledger).toHaveLength(2);
    expect(ledger.some((e) => e.type === 'entrada_compra' && e.qtyMilli === 5000)).toBe(true);
    expect(ledger.some((e) => e.type === 'ajuste_manual' && e.qtyMilli === -2000)).toBe(true);

    // Under skip: row 0 creates, row 1 with same EAN is skipped
    const skipRes = await service.bulkImportProducts({
      conflictPolicy: 'skip',
      rows: [
        { name: 'Suco Uva', ean: '7891112223334', priceCents: 800 },
        { name: 'Suco Uva Dup', ean: '7891112223334', priceCents: 999 },
      ],
    });
    expect(skipRes).toEqual({ created: 1, updated: 0, skipped: 1, errors: [] });
    expect((await service.getProductByEan('7891112223334'))?.priceCents).toBe(800);
  });
});
