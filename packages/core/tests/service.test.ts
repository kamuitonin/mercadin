import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createMercadinService,
  runMigrations,
  type MercadinService,
} from '../src/index.js';
import { BetterSqlite3Adapter } from '../src/node.js';

describe('MercadinService & BetterSqlite3Adapter', () => {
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

  it('serializes concurrent transactions with AsyncMutex', async () => {
    const product = await service.createProduct({
      name: 'Café 500g',
      priceCents: 1800,
      costCents: 1200,
      stockMilli: 0,
      unit: 'un',
    });

    await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        db.transaction(async (tx) => {
          const row = await tx.queryOne<{ stock_milli: number }>(
            'SELECT stock_milli FROM products WHERE id = ?',
            [product.id],
          );
          // Yield to event loop so unserialized transactions would collide
          await new Promise((r) => setTimeout(r, idx % 2 === 0 ? 5 : 2));
          await tx.execute('UPDATE products SET stock_milli = ? WHERE id = ?', [
            (row?.stock_milli ?? 0) + 1000,
            product.id,
          ]);
        }),
      ),
    );

    const updated = await service.getProductById(product.id);
    expect(updated?.stockMilli).toBe(10000);
  });

  it('supports product CRUD, EAN lookup, search, and soft delete', async () => {
    const created = await service.createProduct({
      name: 'Açúcar Cristal 1kg',
      priceCents: 550,
      costCents: 380,
      stockMilli: 5000,
      unit: 'un',
      ean: ' 7891234567890 ',
      minStockMilli: 3000,
      isFavorite: true,
    });

    expect(created.ean).toBe('7891234567890');
    expect(created.isFavorite).toBe(true);

    const byEan = await service.getProductByEan('7891234567890');
    expect(byEan?.id).toBe(created.id);

    const updated = await service.updateProduct(created.id, {
      name: 'Açúcar Cristal Especial 1kg',
      priceCents: 590,
      isFavorite: false,
    });
    expect(updated.name).toBe('Açúcar Cristal Especial 1kg');
    expect(updated.priceCents).toBe(590);
    expect(updated.isFavorite).toBe(false);

    const searchResults = await service.listProducts({ search: 'Especial' });
    expect(searchResults).toHaveLength(1);
    expect(searchResults[0].id).toBe(created.id);

    await service.softDeleteProduct(created.id);
    expect(await service.getProductById(created.id)).toBeNull();
    expect(await service.getProductByEan('7891234567890')).toBeNull();
    expect(await service.listProducts()).toHaveLength(0);
    expect(await service.listProducts({ includeDeleted: true })).toHaveLength(1);
  });

  it('records stock entry with package multiplier (2 × 12 = 24000) and updates weighted avg cost', async () => {
    const product = await service.createProduct({
      name: 'Refrigerante Lata 350ml',
      priceCents: 500,
      costCents: 0,
      stockMilli: 0,
      unit: 'un',
    });

    // Entry 1: zero stock -> cost resets to 250 cents
    const entry1 = await service.recordStockEntry({
      productId: product.id,
      packageCount: 2,
      unitsPerPackage: 12,
      unitCostCents: 250,
      reason: 'Compra fornecedor A',
    });
    expect(entry1.product.stockMilli).toBe(24000);
    expect(entry1.product.costCents).toBe(250);
    expect(entry1.entry.type).toBe('entrada_compra');
    expect(entry1.entry.qtyMilli).toBe(24000);

    // Entry 2: positive stock (24 @ 250 + 24 @ 350) / 48 = 300 cents
    const entry2 = await service.recordStockEntry({
      productId: product.id,
      qtyMilli: 24000,
      unitCostCents: 350,
      reason: 'Compra fornecedor B',
    });
    expect(entry2.product.stockMilli).toBe(48000);
    expect(entry2.product.costCents).toBe(300);

    // Adjustment to negative stock, then recovery resets cost to incoming unit cost
    await service.recordStockAdjustment({
      productId: product.id,
      qtyDeltaMilli: -50000,
      reason: 'Contagem física',
    });
    const afterAdj = await service.getProductById(product.id);
    expect(afterAdj?.stockMilli).toBe(-2000);

    const recovery = await service.recordStockEntry({
      productId: product.id,
      qtyMilli: 10000,
      unitCostCents: 410,
      reason: 'Reposição após negativo',
    });
    expect(recovery.product.stockMilli).toBe(8000);
    expect(recovery.product.costCents).toBe(410);
  });

  it('allows negative stock sales with discrete warning, mixed payments, and void/estorno', async () => {
    const session = await service.openCashSession({ openingFloatCents: 10000 });
    const itemA = await service.createProduct({
      name: 'Arroz 5kg',
      priceCents: 2500,
      costCents: 1800,
      stockMilli: 1000, // Only 1 in stock
      unit: 'un',
    });
    const itemB = await service.createProduct({
      name: 'Queijo Mussarela',
      priceCents: 4000, // R$ 40,00 / kg
      costCents: 2800,
      stockMilli: 0, // Zero in stock
      unit: 'kg',
    });

    // Sell 2 un Arroz (resulting stock: -1000) + 0.500 kg Queijo (resulting stock: -500)
    // Total = 2*2500 + 0.5*4000 = 5000 + 2000 = 7000 cents
    const result = await service.createSale({
      cashSessionId: session.id,
      items: [
        { productId: itemA.id, qtyMilli: 2000 },
        { productId: itemB.id, qtyMilli: 500 },
      ],
      payments: [
        { method: 'cash', amountCents: 3000, receivedCents: 5000 }, // R$ 20,00 change
        { method: 'pix', amountCents: 2500 },
        { method: 'card', amountCents: 1500 },
      ],
    });

    expect(result.sale.totalCents).toBe(7000);
    expect(result.sale.status).toBe('completed');
    expect(result.sale.payments).toHaveLength(3);
    const cashPayment = result.sale.payments.find((p) => p.method === 'cash');
    expect(cashPayment?.changeCents).toBe(2000);
    expect(cashPayment?.receivedCents).toBe(5000);

    // Negative stock warnings returned without blocking sale
    expect(result.negativeStockWarnings).toHaveLength(2);
    expect(result.negativeStockWarnings).toEqual(
      expect.arrayContaining([
        { productId: itemA.id, productName: 'Arroz 5kg', resultingStockMilli: -1000 },
        { productId: itemB.id, productName: 'Queijo Mussarela', resultingStockMilli: -500 },
      ]),
    );

    // Verify stock decremented
    expect((await service.getProductById(itemA.id))?.stockMilli).toBe(-1000);
    expect((await service.getProductById(itemB.id))?.stockMilli).toBe(-500);

    // Void sale (estorno)
    const voided = await service.voidSale(result.sale.id, 'Cliente desistiu');
    expect(voided.status).toBe('voided');
    expect(voided.voidReason).toBe('Cliente desistiu');

    // Stock restored
    expect((await service.getProductById(itemA.id))?.stockMilli).toBe(1000);
    expect((await service.getProductById(itemB.id))?.stockMilli).toBe(0);

    // Ledger contains saida_venda and estorno
    const ledger = await service.listStockLedger({ productId: itemA.id });
    expect(ledger.map((l) => l.type)).toEqual(expect.arrayContaining(['saida_venda', 'estorno']));
    expect(ledger.find((l) => l.type === 'estorno')?.qtyMilli).toBe(2000);
    expect(ledger.find((l) => l.type === 'estorno')?.referenceId).toBe(result.sale.id);
  });

  it('handles cash session open, sangria, reforço, expected cash, and close', async () => {
    const session = await service.openCashSession({
      openingFloatCents: 15000,
      notes: 'Turno manhã',
    });

    await expect(service.openCashSession({ openingFloatCents: 5000 })).rejects.toThrow();

    await service.recordCashMovement({
      cashSessionId: session.id,
      type: 'reforco',
      amountCents: 5000,
      reason: 'Troco adicional',
    });
    await service.recordCashMovement({
      cashSessionId: session.id,
      type: 'sangria',
      amountCents: 3000,
      reason: 'Pagamento pão',
    });

    const p = await service.createProduct({
      name: 'Leite Integral 1L',
      priceCents: 600,
      costCents: 420,
      stockMilli: 10000,
      unit: 'un',
    });

    // Completed sale: R$ 12,00 (R$ 10,00 cash w/ R$ 20,00 received, R$ 2,00 pix)
    await service.createSale({
      cashSessionId: session.id,
      items: [{ productId: p.id, qtyMilli: 2000 }],
      payments: [
        { method: 'cash', amountCents: 1000, receivedCents: 2000 },
        { method: 'pix', amountCents: 200 },
      ],
    });

    // Expected cash = 15000 + 5000 - 3000 + 1000 = 18000
    const expected = await service.getCashSessionExpectedCents(session.id);
    expect(expected).toBe(18000);

    // Close with counted = 17800 (short by 200)
    const closed = await service.closeCashSession({
      cashSessionId: session.id,
      countedCashCents: 17800,
      notes: 'Diferença pequena',
    });
    expect(closed.status).toBe('closed');
    expect(closed.expectedCashCents).toBe(18000);
    expect(closed.countedCashCents).toBe(17800);
    expect(closed.differenceCents).toBe(-200);
    expect(await service.getOpenCashSession()).toBeNull();
  });

  it('aggregates daily summary accurately (completed vs voided, profit, methods, movements, alerts)', async () => {
    const session = await service.openCashSession({ openingFloatCents: 10000 });
    await service.recordCashMovement({
      cashSessionId: session.id,
      type: 'reforco',
      amountCents: 2000,
      reason: 'Troco',
    });
    await service.recordCashMovement({
      cashSessionId: session.id,
      type: 'sangria',
      amountCents: 1500,
      reason: 'Retirada',
    });

    const pLow = await service.createProduct({
      name: 'Feijão 1kg',
      priceCents: 900,
      costCents: 600,
      stockMilli: 3000,
      minStockMilli: 3000,
      unit: 'un',
    });
    const pNeg = await service.createProduct({
      name: 'Óleo de Soja',
      priceCents: 700,
      costCents: 500,
      stockMilli: 0,
      minStockMilli: 2000,
      unit: 'un',
    });

    // Completed sale 1: 2x Feijão (1800 rev, 1200 cost -> 600 profit) paid cash+card
    await service.createSale({
      cashSessionId: session.id,
      items: [{ productId: pLow.id, qtyMilli: 2000 }],
      payments: [
        { method: 'cash', amountCents: 1000, receivedCents: 1000 },
        { method: 'card', amountCents: 800 },
      ],
    });

    // Completed sale 2: 1x Óleo (700 rev, 500 cost -> 200 profit) paid pix -> stock becomes -1000
    await service.createSale({
      cashSessionId: session.id,
      items: [{ productId: pNeg.id, qtyMilli: 1000 }],
      payments: [{ method: 'pix', amountCents: 700 }],
    });

    // Voided sale (must not count toward revenue/profit/payments)
    const toVoid = await service.createSale({
      cashSessionId: session.id,
      items: [{ productId: pLow.id, qtyMilli: 1000 }],
      payments: [{ method: 'cash', amountCents: 900 }],
    });
    await service.voidSale(toVoid.sale.id, 'Erro de bipagem');

    const summary = await service.getDailySummary();
    expect(summary.completedSalesCount).toBe(2);
    expect(summary.voidedSalesCount).toBe(1);
    expect(summary.revenueCents).toBe(2500);
    expect(summary.estimatedCostCents).toBe(1700);
    expect(summary.estimatedProfitCents).toBe(800);

    expect(summary.paymentsByMethod).toEqual(
      expect.arrayContaining([
        { method: 'cash', totalCents: 1000, count: 1 },
        { method: 'pix', totalCents: 700, count: 1 },
        { method: 'card', totalCents: 800, count: 1 },
      ]),
    );
    expect(summary.cashMovements).toEqual({
      sangriaTotalCents: 1500,
      reforcoTotalCents: 2000,
      netCents: 500,
    });

    expect(summary.lowStockProducts.map((p) => p.id)).toContain(pLow.id);
    expect(summary.negativeStockProducts.map((p) => p.id)).toContain(pNeg.id);
  });
});
