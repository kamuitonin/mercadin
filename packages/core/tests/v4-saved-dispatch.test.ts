import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_DISPATCH_CONFIG,
  DEFAULT_STORE_SETTINGS,
  MIGRATIONS,
  createMercadinService,
  runMigrations,
  type MercadinService,
} from '../src/index.js';
import { BetterSqlite3Adapter } from '../src/node.js';
import { SqlJsAdapter } from '../src/web.js';

describe('@mercadin/core v4 saved purchases, sale editing/review & dispatch config', () => {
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

  it('applies Migration 4 cleanly on a fresh SqlJsAdapter database', async () => {
    const webDb = new SqlJsAdapter({ dbName: `v4-fresh-${Math.random().toString(36).slice(2)}` });
    try {
      await runMigrations(webDb);
      const rows = await webDb.query<{ version: number; name: string }>(
        'SELECT version, name FROM schema_migrations ORDER BY version ASC',
      );
      expect(rows.map((r) => r.version)).toEqual([1, 2, 3, 4, 5, 6, 7]);
      expect(rows[3].name).toBe('saved_purchases_sale_review_dispatch');
      expect(rows[4].name).toBe('loyalty_customers_and_rewards');
      expect(rows[5].name).toBe('product_and_sale_taxes');
      expect(rows[6].name).toBe('cash_session_drawer_methods_snapshot');

      const tables = await webDb.query<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('saved_purchases', 'saved_purchase_items') ORDER BY name ASC",
      );
      expect(tables.map((t) => t.name)).toEqual(['saved_purchase_items', 'saved_purchases']);
    } finally {
      await webDb.close();
    }
  });

  it('upgrades an existing v3 database to v4 preserving existing sales with default reviewStatus', async () => {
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
      for (const m of MIGRATIONS.filter((x) => x.version <= 3)) {
        await legacyDb.exec(m.sql);
        await legacyDb.execute(
          'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
          [m.version, m.name, '2026-01-01T00:00:00.000Z'],
        );
      }

      const now = '2026-01-01T12:00:00.000Z';
      await legacyDb.execute(
        `INSERT INTO cash_sessions (id, opening_float_cents, status, opened_at, created_at, updated_at)
         VALUES ('sess-v3', 10000, 'open', ?, ?, ?)`,
        [now, now, now],
      );
      await legacyDb.execute(
        `INSERT INTO sales (id, cash_session_id, total_cents, status, void_reason, created_at, updated_at, deleted_at)
         VALUES ('sale-v3', 'sess-v3', 2500, 'completed', NULL, ?, ?, NULL)`,
        [now, now],
      );

      await runMigrations(legacyDb);

      const versions = await legacyDb.query<{ version: number }>(
        'SELECT version FROM schema_migrations ORDER BY version ASC',
      );
      expect(versions.map((v) => v.version)).toEqual([1, 2, 3, 4, 5, 6, 7]);

      const upgradedService = createMercadinService(legacyDb);
      const sale = await upgradedService.getSaleById('sale-v3');
      expect(sale).not.toBeNull();
      expect(sale?.totalCents).toBe(2500);
      expect(sale?.reviewStatus).toBe('pending_review');
      expect(sale?.customerName).toBeNull();
      expect(sale?.customerEmail).toBeNull();
      expect(sale?.customerPhone).toBeNull();
      expect(sale?.notes).toBeNull();
      expect(sale?.sentAt).toBeNull();
      expect(sale?.sentVia).toBeNull();
    } finally {
      await legacyDb.close();
    }
  });

  it('handles full saved purchase lifecycle without open cash session until finalize', async () => {
    const coffee = await service.createProduct({
      name: 'Café Torrado',
      priceCents: 1800,
      costCents: 1000,
      stockMilli: 10000,
      unit: 'un',
    });
    const cheese = await service.createProduct({
      name: 'Queijo Minas',
      priceCents: 4500,
      costCents: 3000,
      stockMilli: 5000,
      unit: 'kg',
    });

    // No cash session open: creating a saved purchase must succeed with zero stock impact
    const draft = await service.createSavedPurchase({
      label: 'Encomenda Mesa 4',
      customerName: 'Ana Silva',
      customerEmail: 'ana@example.com',
      customerPhone: '+5511999990000',
      notes: 'Entregar à tarde',
      items: [{ productId: coffee.id, qtyMilli: 2000 }],
    });
    expect(draft.status).toBe('draft');
    expect(draft.totalCents).toBe(3600);
    expect(draft.items).toHaveLength(1);
    expect(draft.convertedSaleId).toBeNull();
    expect(draft.sentAt).toBeNull();
    expect(draft.sentVia).toBeNull();
    expect((await service.getProductById(coffee.id))?.stockMilli).toBe(10000);
    expect(await service.listStockLedger()).toHaveLength(0);

    // Edit draft items and metadata; soft-deleted old item must not appear
    const updated = await service.updateSavedPurchase(draft.id, {
      label: 'Encomenda Mesa 4 (atualizada)',
      notes: 'Sem açúcar',
      items: [
        { productId: coffee.id, qtyMilli: 1000 },
        { productId: cheese.id, qtyMilli: 500 },
      ],
    });
    expect(updated.label).toBe('Encomenda Mesa 4 (atualizada)');
    expect(updated.notes).toBe('Sem açúcar');
    expect(updated.totalCents).toBe(1800 + 2250);
    expect(updated.items).toHaveLength(2);
    expect((await service.getProductById(coffee.id))?.stockMilli).toBe(10000);

    // Mark sent
    const sent = await service.markSavedPurchaseSent(draft.id, 'whatsapp');
    expect(sent.sentAt).toBeTruthy();
    expect(sent.sentVia).toBe('whatsapp');

    // Create a second draft and discard it
    const draft2 = await service.createSavedPurchase({
      label: 'Orçamento Cancelado',
      items: [{ productId: coffee.id, qtyMilli: 1000 }],
    });
    const discarded = await service.discardSavedPurchase(draft2.id);
    expect(discarded.status).toBe('discarded');
    await expect(
      service.updateSavedPurchase(draft2.id, { label: 'Nope' }),
    ).rejects.toThrow();
    await expect(service.discardSavedPurchase(draft2.id)).rejects.toThrow();

    // listSavedPurchases filtering & default behavior (all non-deleted)
    const all = await service.listSavedPurchases();
    expect(all).toHaveLength(2);
    const onlyDrafts = await service.listSavedPurchases({ status: 'draft' });
    expect(onlyDrafts.map((d) => d.id)).toEqual([draft.id]);

    // Finalizing requires an open cash session
    await expect(
      service.finalizeSavedPurchase(draft.id, {
        cashSessionId: 'nonexistent',
        payments: [{ method: 'cash', amountCents: 4050 }],
      }),
    ).rejects.toThrow();

    // Open cash session and finalize
    const session = await service.openCashSession({ openingFloatCents: 5000 });
    const finalized = await service.finalizeSavedPurchase(draft.id, {
      cashSessionId: session.id,
      payments: [{ method: 'cash', amountCents: 4050, receivedCents: 5000 }],
      notes: 'Pago na retirada',
      reviewStatus: 'validated',
    });

    expect(finalized.sale.totalCents).toBe(4050);
    expect(finalized.sale.customerName).toBe('Ana Silva');
    expect(finalized.sale.customerEmail).toBe('ana@example.com');
    expect(finalized.sale.customerPhone).toBe('+5511999990000');
    expect(finalized.sale.notes).toBe('Pago na retirada');
    expect(finalized.sale.reviewStatus).toBe('validated');
    expect(finalized.sale.payments[0].changeCents).toBe(950);

    // Draft marked converted
    const convertedDraft = await service.getSavedPurchase(draft.id);
    expect(convertedDraft?.status).toBe('converted');
    expect(convertedDraft?.convertedSaleId).toBe(finalized.sale.id);
    await expect(
      service.finalizeSavedPurchase(draft.id, {
        cashSessionId: session.id,
        payments: [{ method: 'cash', amountCents: 4050 }],
      }),
    ).rejects.toThrow();

    // Stock deducted and cash session expected updated
    expect((await service.getProductById(coffee.id))?.stockMilli).toBe(9000);
    expect((await service.getProductById(cheese.id))?.stockMilli).toBe(4500);
    expect(await service.getCashSessionExpectedCents(session.id)).toBe(9050);
  });

  it('edits completed sales while keeping immutable stock ledger, hydration, and expected cash accurate', async () => {
    const p1 = await service.createProduct({
      name: 'Arroz 5kg',
      priceCents: 3000,
      costCents: 2000,
      stockMilli: 10000,
      unit: 'un',
    });
    const p2 = await service.createProduct({
      name: 'Feijão 1kg',
      priceCents: 900,
      costCents: 600,
      stockMilli: 2000,
      unit: 'un',
    });
    const session = await service.openCashSession({ openingFloatCents: 10000 });

    const created = await service.createSale({
      cashSessionId: session.id,
      items: [{ productId: p1.id, qtyMilli: 2000 }],
      payments: [{ method: 'cash', amountCents: 6000, receivedCents: 10000 }],
      customerName: 'Carlos',
    });
    expect(created.sale.reviewStatus).toBe('pending_review');
    expect((await service.getProductById(p1.id))?.stockMilli).toBe(8000);
    expect(await service.getCashSessionExpectedCents(session.id)).toBe(16000);

    // Changing items without matching payments fails atomically
    await expect(
      service.updateSale(created.sale.id, {
        items: [{ productId: p1.id, qtyMilli: 3000 }],
      }),
    ).rejects.toThrow(/payments sum/i);
    expect((await service.getProductById(p1.id))?.stockMilli).toBe(8000);

    // Update items (including duplicate productId p2 exceeding stock) & switch payment to mixed
    const updated = await service.updateSale(created.sale.id, {
      items: [
        { productId: p1.id, qtyMilli: 1000 }, // 3000
        { productId: p2.id, qtyMilli: 2000 }, // 1800
        { productId: p2.id, qtyMilli: 1000 }, // 900 -> stock goes to -1000
      ],
      payments: [
        { method: 'cash', amountCents: 2700, receivedCents: 3000 },
        { method: 'pix', amountCents: 3000 },
      ],
      customerEmail: 'carlos@example.com',
      notes: 'Ajustado no balcão',
      reviewStatus: 'validated',
    });

    expect(updated.sale.totalCents).toBe(5700);
    expect(updated.sale.customerName).toBe('Carlos');
    expect(updated.sale.customerEmail).toBe('carlos@example.com');
    expect(updated.sale.notes).toBe('Ajustado no balcão');
    expect(updated.sale.reviewStatus).toBe('validated');

    // Hydration must NOT return soft-deleted old items/payments
    expect(updated.sale.items).toHaveLength(3);
    expect(updated.sale.payments).toHaveLength(2);
    const reloaded = await service.getSaleById(created.sale.id);
    expect(reloaded?.items).toHaveLength(3);
    expect(reloaded?.payments).toHaveLength(2);

    // Negative stock warning for p2
    expect(updated.negativeStockWarnings).toEqual([
      {
        productId: p2.id,
        productName: 'Feijão 1kg',
        resultingStockMilli: -1000,
      },
    ]);

    // Net stock matches exactly
    expect((await service.getProductById(p1.id))?.stockMilli).toBe(9000);
    expect((await service.getProductById(p2.id))?.stockMilli).toBe(-1000);

    // Immutable stock ledger contains original saida_venda, estorno, and new saida_venda
    const p1Ledger = await service.listStockLedger({ productId: p1.id });
    expect(p1Ledger.map((e) => e.type).sort()).toEqual(['estorno', 'saida_venda', 'saida_venda']);
    expect(p1Ledger.reduce((acc, e) => acc + e.qtyMilli, 0)).toBe(-1000);

    // Expected cash updated accurately (10000 float + 2700 cash; pix excluded)
    expect(await service.getCashSessionExpectedCents(session.id)).toBe(12700);

    // Metadata-only update does not touch stock ledger
    const ledgerCountBefore = (await service.listStockLedger()).length;
    await service.updateSale(created.sale.id, { notes: 'Só nota atualizada' });
    expect((await service.listStockLedger()).length).toBe(ledgerCountBefore);

    // Voided sale cannot be updated
    await service.voidSale(created.sale.id, 'Teste estorno');
    await expect(service.updateSale(created.sale.id, { notes: 'Nope' })).rejects.toThrow();
  });

  it('marks sale review status, records sent channel, and filters listSales by reviewStatus', async () => {
    const product = await service.createProduct({
      name: 'Leite',
      priceCents: 600,
      costCents: 400,
      stockMilli: 10000,
      unit: 'un',
    });
    const session = await service.openCashSession({ openingFloatCents: 0 });

    const s1 = await service.createSale({
      cashSessionId: session.id,
      items: [{ productId: product.id, qtyMilli: 1000 }],
      payments: [{ method: 'pix', amountCents: 600 }],
    });
    const s2 = await service.createSale({
      cashSessionId: session.id,
      items: [{ productId: product.id, qtyMilli: 1000 }],
      payments: [{ method: 'pix', amountCents: 600 }],
    });

    await service.markSaleReviewStatus(s1.sale.id, 'validated');
    const sentSale = await service.markSaleReviewStatus(s2.sale.id, 'sent', 'email');
    expect(sentSale.reviewStatus).toBe('sent');
    expect(sentSale.sentAt).toBeTruthy();
    expect(sentSale.sentVia).toBe('email');

    const pending = await service.listSales({ reviewStatus: 'pending_review' });
    const validated = await service.listSales({ reviewStatus: 'validated' });
    const sent = await service.listSales({ reviewStatus: 'sent' });
    expect(pending).toHaveLength(0);
    expect(validated.map((s) => s.id)).toEqual([s1.sale.id]);
    expect(sent.map((s) => s.id)).toEqual([s2.sale.id]);

    // Invalid reviewStatus rejected
    await expect(
      service.markSaleReviewStatus(s1.sale.id, 'invalid' as never),
    ).rejects.toThrow();
  });

  it('persists dispatchConfig and merges safely with defaults for legacy store_settings JSON', async () => {
    const initial = await service.getStoreSettings();
    expect(initial.dispatchConfig).toEqual(DEFAULT_DISPATCH_CONFIG);
    expect(initial).toEqual(DEFAULT_STORE_SETTINGS);

    const updated = await service.updateStoreSettings({
      dispatchConfig: {
        webhookUrl: ' https://hooks.example.com/mercadin ',
        webhookAuthHeader: 'Bearer secret-token',
        defaultEmail: '  caixa@example.com  ',
        defaultPhone: '   ',
        autoSendOnValidate: true,
      },
    });
    expect(updated.dispatchConfig).toEqual({
      webhookUrl: 'https://hooks.example.com/mercadin',
      webhookAuthHeader: 'Bearer secret-token',
      defaultEmail: 'caixa@example.com',
      defaultPhone: null,
      autoSendOnValidate: true,
    });

    const reloaded = await service.getStoreSettings();
    expect(reloaded.dispatchConfig).toEqual(updated.dispatchConfig);

    // Simulate legacy v3 JSON without dispatchConfig
    const legacyV3Json = JSON.stringify({
      storeName: 'Loja V3',
      storeSubtitle: 'Antiga',
      logoDataUrl: null,
      themeColor: 'emerald',
      currencyCode: 'BRL',
      currencyLocale: 'pt-BR',
      currencySymbol: null,
      language: 'pt',
      paymentMethods: DEFAULT_STORE_SETTINGS.paymentMethods,
    });
    await db.execute(
      `INSERT INTO store_settings (key, value_json, updated_at)
       VALUES ('store_config', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`,
      [legacyV3Json, new Date().toISOString()],
    );

    const merged = await service.getStoreSettings();
    expect(merged.storeName).toBe('Loja V3');
    expect(merged.dispatchConfig).toEqual(DEFAULT_DISPATCH_CONFIG);
  });
});
