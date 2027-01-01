import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_LOYALTY_CONFIG,
  DEFAULT_STORE_SETTINGS,
  MIGRATIONS,
  createMercadinService,
  normalizePhone,
  runMigrations,
  type MercadinService,
} from '../src/index.js';
import { BetterSqlite3Adapter } from '../src/node.js';
import { SqlJsAdapter } from '../src/web.js';

describe('@mercadin/core v5 loyalty card & customers CRM', () => {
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

  it('applies Migration 5 cleanly on a fresh SqlJsAdapter database', async () => {
    const webDb = new SqlJsAdapter({ dbName: `v5-fresh-${Math.random().toString(36).slice(2)}` });
    try {
      await runMigrations(webDb);
      const rows = await webDb.query<{ version: number; name: string }>(
        'SELECT version, name FROM schema_migrations ORDER BY version ASC',
      );
      expect(rows.map((r) => r.version)).toEqual([1, 2, 3, 4, 5, 6, 7]);
      expect(rows[4].name).toBe('loyalty_customers_and_rewards');
      expect(rows[5].name).toBe('product_and_sale_taxes');
      expect(rows[6].name).toBe('cash_session_drawer_methods_snapshot');

      const tables = await webDb.query<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('customers', 'loyalty_ledger') ORDER BY name ASC",
      );
      expect(tables.map((t) => t.name)).toEqual(['customers', 'loyalty_ledger']);

      const indexes = await webDb.query<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND name IN ('idx_customers_phone_normalized', 'idx_sales_customer') ORDER BY name ASC",
      );
      expect(indexes.map((i) => i.name)).toEqual([
        'idx_customers_phone_normalized',
        'idx_sales_customer',
      ]);
    } finally {
      await webDb.close();
    }
  });

  it('upgrades an existing v4 database to v5 preserving sales with default loyalty fields', async () => {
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
      for (const m of MIGRATIONS.filter((x) => x.version <= 4)) {
        await legacyDb.exec(m.sql);
        await legacyDb.execute(
          'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
          [m.version, m.name, '2026-01-01T00:00:00.000Z'],
        );
      }

      const now = '2026-01-01T12:00:00.000Z';
      await legacyDb.execute(
        `INSERT INTO products (id, name, price_cents, cost_cents, stock_milli, unit, created_at, updated_at)
         VALUES ('prod-v4', 'Coffee Beans', 2000, 1200, 5000, 'un', ?, ?)`,
        [now, now],
      );
      await legacyDb.execute(
        `INSERT INTO cash_sessions (id, opening_float_cents, status, opened_at, created_at, updated_at)
         VALUES ('sess-v4', 5000, 'open', ?, ?, ?)`,
        [now, now, now],
      );
      await legacyDb.execute(
        `INSERT INTO sales (id, cash_session_id, total_cents, status, void_reason, created_at, updated_at, deleted_at)
         VALUES ('sale-v4', 'sess-v4', 2000, 'completed', NULL, ?, ?, NULL)`,
        [now, now],
      );
      await legacyDb.execute(
        `INSERT INTO sale_items (id, sale_id, product_id, product_name, unit, qty_milli, unit_price_cents, unit_cost_cents, line_total_cents, created_at, updated_at)
         VALUES ('item-v4', 'sale-v4', 'prod-v4', 'Coffee Beans', 'un', 1000, 2000, 1200, 2000, ?, ?)`,
        [now, now],
      );

      await runMigrations(legacyDb);

      const versions = await legacyDb.query<{ version: number }>(
        'SELECT version FROM schema_migrations ORDER BY version ASC',
      );
      expect(versions.map((v) => v.version)).toEqual([1, 2, 3, 4, 5, 6, 7]);

      const upgraded = createMercadinService(legacyDb);
      const sale = await upgraded.getSaleById('sale-v4');
      expect(sale).not.toBeNull();
      expect(sale?.customerId).toBeNull();
      expect(sale?.loyaltyEarnedCents).toBe(0);
      expect(sale?.loyaltyRewardsUnlocked).toBe(0);
      expect(sale?.loyaltyRewardsRedeemed).toBe(0);
      expect(sale?.items[0].isLoyaltyReward).toBe(false);
    } finally {
      await legacyDb.close();
    }
  });

  it('normalizes phones, enforces uniqueness among active customers, and manages opt-in timestamps', async () => {
    expect(normalizePhone('+55 (11) 98765-4321')).toBe('5511987654321');
    expect(normalizePhone('11-2345-6789')).toBe('1123456789');

    await expect(service.createCustomer({ phone: '123-45' })).rejects.toThrow(/6 digits/i);
    await expect(
      service.createCustomer({ phone: '+1 555-123-4567', birthday: '2026-13-01' }),
    ).rejects.toThrow(/birthday/i);

    const created = await service.createCustomer({
      phone: ' +1 (555) 123-4567 ',
      name: 'Alice Johnson',
      email: 'alice@example.com',
      birthday: '1992-05-14',
      notes: 'Regular morning buyer',
      whatsappOptIn: true,
    });
    expect(created.phone).toBe('+1 (555) 123-4567');
    expect(created.phoneNormalized).toBe('15551234567');
    expect(created.whatsappOptIn).toBe(true);
    expect(created.whatsappOptInAt).toBeTruthy();
    expect(created.loyaltyProgressCents).toBe(0);
    expect(created.loyaltyRewardsAvailable).toBe(0);

    // Lookup ignores formatting
    const byPhone = await service.getCustomerByPhone('15551234567');
    expect(byPhone?.id).toBe(created.id);

    // Duplicate normalized phone rejected (explicit +1 under default BRL store)
    await expect(service.createCustomer({ phone: '+1-555-123-4567' })).rejects.toThrow(
      /already exists/i,
    );

    // Flip opt-in off clears whatsappOptInAt; flipping back on sets a timestamp
    const optedOut = await service.updateCustomer(created.id, { whatsappOptIn: false });
    expect(optedOut.whatsappOptIn).toBe(false);
    expect(optedOut.whatsappOptInAt).toBeNull();

    const optedBackIn = await service.updateCustomer(created.id, {
      whatsappOptIn: true,
      birthday: '05-14',
    });
    expect(optedBackIn.whatsappOptIn).toBe(true);
    expect(optedBackIn.whatsappOptInAt).toBeTruthy();
    expect(optedBackIn.birthday).toBe('05-14');

    // Soft-delete frees the normalized phone for reuse
    await service.softDeleteCustomer(created.id);
    expect(await service.getCustomerById(created.id)).toBeNull();
    const recreated = await service.createCustomer({ phone: '+1 555-123-4567', name: 'Alice New' });
    expect(recreated.id).not.toBe(created.id);
    expect(recreated.name).toBe('Alice New');
  });

  it('handles rollover math and multi-reward unlock in a single purchase', async () => {
    await service.updateStoreSettings({
      loyaltyConfig: {
        enabled: true,
        spendThresholdCents: 10000,
        expirationDays: null,
        defaultPhoneCountryCode: '55',
        rewardProducts: [],
      },
    });

    const item = await service.createProduct({
      name: 'Espresso Pack',
      priceCents: 3000,
      costCents: 1500,
      stockMilli: 20000,
      unit: 'un',
    });
    const session = await service.openCashSession({ openingFloatCents: 0 });
    const customer = await service.createCustomer({
      phone: '+55 11 90000-0001',
      name: 'Bruno',
      email: 'bruno@example.com',
    });

    // Purchase 1: 2 * 3000 = 6000 -> progress 6000, 0 rewards
    const sale1 = await service.createSale({
      cashSessionId: session.id,
      customerId: customer.id,
      items: [{ productId: item.id, qtyMilli: 2000 }],
      payments: [{ method: 'card', amountCents: 6000 }],
    });
    expect(sale1.sale.customerId).toBe(customer.id);
    expect(sale1.sale.customerName).toBe('Bruno');
    expect(sale1.sale.customerEmail).toBe('bruno@example.com');
    expect(sale1.sale.customerPhone).toBe('+55 11 90000-0001');
    expect(sale1.sale.loyaltyEarnedCents).toBe(6000);
    expect(sale1.sale.loyaltyRewardsUnlocked).toBe(0);
    expect(sale1.sale.loyaltyRewardsRedeemed).toBe(0);

    let c = await service.getCustomerById(customer.id);
    expect(c?.loyaltyProgressCents).toBe(6000);
    expect(c?.loyaltyRewardsAvailable).toBe(0);
    expect(c?.lastPurchaseAt).toBeTruthy();

    // Purchase 2: 9 * 3000 = 27000 -> total 33000 -> 3 rewards unlocked, 3000 rollover
    const sale2 = await service.createSale({
      cashSessionId: session.id,
      customerId: customer.id,
      items: [{ productId: item.id, qtyMilli: 9000 }],
      payments: [{ method: 'pix', amountCents: 27000 }],
    });
    expect(sale2.sale.loyaltyEarnedCents).toBe(27000);
    expect(sale2.sale.loyaltyRewardsUnlocked).toBe(3);

    c = await service.getCustomerById(customer.id);
    expect(c?.loyaltyProgressCents).toBe(3000);
    expect(c?.loyaltyRewardsAvailable).toBe(3);

    const ledger = await service.listLoyaltyLedger({ customerId: customer.id });
    expect(ledger).toHaveLength(3);
    const unlockEntry = ledger.find((e) => e.type === 'reward_unlocked');
    expect(unlockEntry?.spendDeltaCents).toBe(-30000);
    expect(unlockEntry?.rewardsDelta).toBe(3);
    expect(unlockEntry?.saleId).toBe(sale2.sale.id);
  });

  it('protects against earning on reward items, allows combined and standalone 0.00 redemption, and tracks COGS', async () => {
    const paidProduct = await service.createProduct({
      name: 'Artisan Bread',
      priceCents: 4000,
      costCents: 2000,
      stockMilli: 10000,
      unit: 'un',
    });
    const rewardProduct = await service.createProduct({
      name: 'Free Muffin',
      priceCents: 2500,
      costCents: 900,
      stockMilli: 10000,
      unit: 'un',
    });

    await service.updateStoreSettings({
      loyaltyConfig: {
        enabled: true,
        spendThresholdCents: 10000,
        expirationDays: null,
        defaultPhoneCountryCode: null,
        rewardProducts: [{ productId: rewardProduct.id, qtyMilli: 1000 }],
      },
    });

    const session = await service.openCashSession({ openingFloatCents: 0 });
    const customer = await service.createCustomer({ phone: '11999998888', name: 'Clara' });

    // Redeeming without customerId fails
    await expect(
      service.createSale({
        cashSessionId: session.id,
        items: [{ productId: rewardProduct.id, qtyMilli: 1000, isLoyaltyReward: true }],
        payments: [],
      }),
    ).rejects.toThrow(/customer/i);

    // Redeeming with 0 available rewards fails atomically (stock unchanged)
    await expect(
      service.createSale({
        cashSessionId: session.id,
        customerId: customer.id,
        items: [{ productId: rewardProduct.id, qtyMilli: 1000, isLoyaltyReward: true }],
        payments: [],
      }),
    ).rejects.toThrow(/insufficient/i);
    expect((await service.getProductById(rewardProduct.id))?.stockMilli).toBe(10000);

    // Grant 2 rewards via manual adjust
    await service.adjustCustomerLoyalty({
      customerId: customer.id,
      rewardsDelta: 2,
      reason: 'VIP welcome gift',
    });

    // Combined sale: 1 paid (4000) + 1 reward (unit price zeroed, does NOT count toward earn)
    const combined = await service.createSale({
      cashSessionId: session.id,
      customerId: customer.id,
      items: [
        { productId: paidProduct.id, qtyMilli: 1000 },
        { productId: rewardProduct.id, qtyMilli: 1000, isLoyaltyReward: true },
      ],
      payments: [{ method: 'cash', amountCents: 4000 }],
    });
    expect(combined.sale.totalCents).toBe(4000);
    expect(combined.sale.loyaltyEarnedCents).toBe(4000);
    expect(combined.sale.loyaltyRewardsRedeemed).toBe(1);
    const rewardLine = combined.sale.items.find((i) => i.isLoyaltyReward);
    expect(rewardLine?.unitPriceCents).toBe(0);
    expect(rewardLine?.lineTotalCents).toBe(0);
    expect(rewardLine?.unitCostCents).toBe(900);

    let c = await service.getCustomerById(customer.id);
    expect(c?.loyaltyProgressCents).toBe(4000); // NOT 6500
    expect(c?.loyaltyRewardsAvailable).toBe(1);

    // Unconfigured product rejected by redeemCustomerReward
    await expect(
      service.redeemCustomerReward({
        customerId: customer.id,
        cashSessionId: session.id,
        productId: paidProduct.id,
      }),
    ).rejects.toThrow(/not configured/i);

    // Standalone 0.00 redemption with payments rejected
    await expect(
      service.createSale({
        cashSessionId: session.id,
        customerId: customer.id,
        items: [{ productId: rewardProduct.id, qtyMilli: 1000, isLoyaltyReward: true }],
        payments: [{ method: 'cash', amountCents: 100 }],
      }),
    ).rejects.toThrow(/cannot include payments/i);

    // Standalone 0.00 redemption via redeemCustomerReward succeeds with 0 payment rows
    const standalone = await service.redeemCustomerReward({
      customerId: customer.id,
      cashSessionId: session.id,
      productId: rewardProduct.id,
      notes: 'Counter redemption',
    });
    expect(standalone.sale.totalCents).toBe(0);
    expect(standalone.sale.payments).toHaveLength(0);
    expect(standalone.sale.loyaltyRewardsRedeemed).toBe(1);
    expect(standalone.sale.items[0].isLoyaltyReward).toBe(true);
    expect(standalone.sale.items[0].unitPriceCents).toBe(0);
    expect(standalone.sale.items[0].unitCostCents).toBe(900);

    const paymentRows = await db.query(
      'SELECT * FROM sale_payments WHERE sale_id = ?',
      [standalone.sale.id],
    );
    expect(paymentRows).toHaveLength(0);

    // Stock deducted for both redemptions
    expect((await service.getProductById(rewardProduct.id))?.stockMilli).toBe(8000);
    expect((await service.getProductById(paidProduct.id))?.stockMilli).toBe(9000);

    c = await service.getCustomerById(customer.id);
    expect(c?.loyaltyRewardsAvailable).toBe(0);

    // DailySummary reflects revenue 4000 and full COGS: 2000 + 900 + 900 = 3800 -> profit 200
    const summary = await service.getDailySummary();
    expect(summary.completedSalesCount).toBe(2);
    expect(summary.revenueCents).toBe(4000);
    expect(summary.estimatedCostCents).toBe(3800);
    expect(summary.estimatedProfitCents).toBe(200);
  });

  it('reverses loyalty accurately on voidSale, including clamping at zero when reward was already spent', async () => {
    const product = await service.createProduct({
      name: 'Bag of Beans',
      priceCents: 5000,
      costCents: 2500,
      stockMilli: 20000,
      unit: 'un',
    });
    const gift = await service.createProduct({
      name: 'Cookie',
      priceCents: 1000,
      costCents: 400,
      stockMilli: 20000,
      unit: 'un',
    });

    await service.updateStoreSettings({
      loyaltyConfig: {
        enabled: true,
        spendThresholdCents: 10000,
        expirationDays: null,
        defaultPhoneCountryCode: null,
        rewardProducts: [{ productId: gift.id, qtyMilli: 1000 }],
      },
    });

    const session = await service.openCashSession({ openingFloatCents: 0 });
    const customer = await service.createCustomer({ phone: '11888887777', name: 'Diego' });

    // Seed progress = 8000
    await service.adjustCustomerLoyalty({
      customerId: customer.id,
      spendDeltaCents: 8000,
      reason: 'Seed progress',
    });

    // Sale A: 5000 -> total 13000 -> unlocks 1 reward, remaining 3000
    const saleA = await service.createSale({
      cashSessionId: session.id,
      customerId: customer.id,
      items: [{ productId: product.id, qtyMilli: 1000 }],
      payments: [{ method: 'pix', amountCents: 5000 }],
    });
    let c = await service.getCustomerById(customer.id);
    expect(c?.loyaltyProgressCents).toBe(3000);
    expect(c?.loyaltyRewardsAvailable).toBe(1);

    // Editing items on a sale with loyalty activity is rejected, metadata edit allowed
    await expect(
      service.updateSale(saleA.sale.id, {
        items: [{ productId: product.id, qtyMilli: 2000 }],
      }),
    ).rejects.toThrow(/void and recreate/i);
    const metaUpdated = await service.updateSale(saleA.sale.id, { notes: 'Updated note' });
    expect(metaUpdated.sale.notes).toBe('Updated note');

    // Void Sale A while reward is unspent -> exact restoration back to (8000, 0)
    await service.voidSale(saleA.sale.id, 'Customer returned');
    c = await service.getCustomerById(customer.id);
    expect(c?.loyaltyProgressCents).toBe(8000);
    expect(c?.loyaltyRewardsAvailable).toBe(0);

    // Sale B: 5000 -> unlocks 1 reward, remaining 3000
    const saleB = await service.createSale({
      cashSessionId: session.id,
      customerId: customer.id,
      items: [{ productId: product.id, qtyMilli: 1000 }],
      payments: [{ method: 'pix', amountCents: 5000 }],
    });
    // Redeem the reward in Sale C
    const saleC = await service.redeemCustomerReward({
      customerId: customer.id,
      cashSessionId: session.id,
      productId: gift.id,
    });
    c = await service.getCustomerById(customer.id);
    expect(c?.loyaltyRewardsAvailable).toBe(0);
    expect(c?.loyaltyProgressCents).toBe(3000);

    // Void Sale B even though reward was already spent -> never throws, clamps >= 0
    await service.voidSale(saleB.sale.id, 'Chargeback');
    c = await service.getCustomerById(customer.id);
    expect(c?.loyaltyRewardsAvailable).toBe(0);
    expect(c?.loyaltyProgressCents).toBe(0);

    const reversalRows = (await service.listLoyaltyLedger({ customerId: customer.id })).filter(
      (e) => e.saleId === saleB.sale.id && e.type === 'reversal',
    );
    expect(reversalRows.length).toBe(2);

    // Void redemption Sale C restores the redeemed reward (+1)
    await service.voidSale(saleC.sale.id, 'Wrong gift');
    c = await service.getCustomerById(customer.id);
    expect(c?.loyaltyRewardsAvailable).toBe(1);
  });

  it('lazily expires stale loyalty progress and rewards on reads, lists, and sales', async () => {
    await service.updateStoreSettings({
      loyaltyConfig: {
        enabled: true,
        spendThresholdCents: 10000,
        expirationDays: 30,
        defaultPhoneCountryCode: null,
        rewardProducts: [],
      },
    });

    const stale = await service.createCustomer({ phone: '11777776666', name: 'Eva' });
    await service.adjustCustomerLoyalty({
      customerId: stale.id,
      spendDeltaCents: 4500,
      rewardsDelta: 2,
      reason: 'Prior balance',
    });

    const fortyDaysAgo = new Date(Date.now() - 40 * 86_400_000).toISOString();
    await db.execute(
      'UPDATE customers SET last_purchase_at = ?, created_at = ? WHERE id = ?',
      [fortyDaysAgo, fortyDaysAgo, stale.id],
    );

    // listCustomers with hasAvailableRewards: true triggers lazy expiration first
    const withRewards = await service.listCustomers({ hasAvailableRewards: true });
    expect(withRewards).toHaveLength(0);

    const after = await service.getCustomerById(stale.id);
    expect(after?.loyaltyProgressCents).toBe(0);
    expect(after?.loyaltyRewardsAvailable).toBe(0);

    const ledger = await service.listLoyaltyLedger({ customerId: stale.id });
    const exp = ledger.find((e) => e.type === 'expiration');
    expect(exp).toBeDefined();
    expect(exp?.spendDeltaCents).toBe(-4500);
    expect(exp?.rewardsDelta).toBe(-2);

    // Active customer within expiration window is NOT expired
    const fresh = await service.createCustomer({ phone: '11777775555', name: 'Frank' });
    await service.adjustCustomerLoyalty({
      customerId: fresh.id,
      spendDeltaCents: 2000,
      rewardsDelta: 1,
      reason: 'Recent balance',
    });
    const tenDaysAgo = new Date(Date.now() - 10 * 86_400_000).toISOString();
    await db.execute('UPDATE customers SET last_purchase_at = ? WHERE id = ?', [
      tenDaysAgo,
      fresh.id,
    ]);
    const freshRead = await service.getCustomerByPhone('11-77777-5555');
    expect(freshRead?.loyaltyProgressCents).toBe(2000);
    expect(freshRead?.loyaltyRewardsAvailable).toBe(1);
  });

  it('validates adjustCustomerLoyalty and blocks negative resulting balances', async () => {
    const customer = await service.createCustomer({ phone: '11666665555', name: 'Grace' });

    await expect(
      service.adjustCustomerLoyalty({ customerId: customer.id, spendDeltaCents: 100, reason: '  ' }),
    ).rejects.toThrow(/reason/i);

    await expect(
      service.adjustCustomerLoyalty({ customerId: customer.id, reason: 'No-op' }),
    ).rejects.toThrow(/non-zero/i);

    await expect(
      service.adjustCustomerLoyalty({
        customerId: customer.id,
        spendDeltaCents: -100,
        reason: 'Underflow',
      }),
    ).rejects.toThrow(/negative/i);

    await expect(
      service.adjustCustomerLoyalty({
        customerId: customer.id,
        rewardsDelta: -1,
        reason: 'Underflow reward',
      }),
    ).rejects.toThrow(/negative/i);

    const adjusted = await service.adjustCustomerLoyalty({
      customerId: customer.id,
      spendDeltaCents: 2500,
      rewardsDelta: 1,
      reason: 'Bonus campaign',
    });
    expect(adjusted.customer.loyaltyProgressCents).toBe(2500);
    expect(adjusted.customer.loyaltyRewardsAvailable).toBe(1);
    expect(adjusted.entry.type).toBe('manual_adjust');
    expect(adjusted.entry.spendDeltaCents).toBe(2500);
    expect(adjusted.entry.rewardsDelta).toBe(1);
  });

  it('filters listCustomers and aggregates accurate KPIs and topProducts in getCustomerProfile', async () => {
    await service.updateStoreSettings({
      loyaltyConfig: {
        enabled: true,
        spendThresholdCents: 10000,
        expirationDays: null,
        defaultPhoneCountryCode: null,
        rewardProducts: [],
      },
    });

    const pCoffee = await service.createProduct({
      name: 'House Coffee',
      priceCents: 1500,
      costCents: 500,
      stockMilli: 50000,
      unit: 'un',
    });
    const pTea = await service.createProduct({
      name: 'Green Tea',
      priceCents: 1000,
      costCents: 300,
      stockMilli: 50000,
      unit: 'un',
    });

    const session = await service.openCashSession({ openingFloatCents: 0 });
    const c1 = await service.createCustomer({
      phone: '+1 (555) 222-3333',
      name: 'Helena',
      birthday: '1990-08-20',
      whatsappOptIn: true,
    });
    const c2 = await service.createCustomer({
      phone: '+1 (555) 444-5555',
      name: 'Igor',
      birthday: '08-05',
      whatsappOptIn: false,
    });
    await service.createCustomer({
      phone: '+1 (555) 666-7777',
      name: 'Julia',
      birthday: '1988-12-01',
      whatsappOptIn: true,
    });

    // Helena: 2 completed sales (12000 + 3000 = 15000, avg 7500) + 1 voided (excluded)
    await service.createSale({
      cashSessionId: session.id,
      customerId: c1.id,
      items: [{ productId: pCoffee.id, qtyMilli: 8000 }], // 12000 -> unlocks 1 reward
      payments: [{ method: 'card', amountCents: 12000 }],
    });
    await service.createSale({
      cashSessionId: session.id,
      customerId: c1.id,
      items: [{ productId: pTea.id, qtyMilli: 3000 }], // 3000
      payments: [{ method: 'cash', amountCents: 3000 }],
    });
    const voided = await service.createSale({
      cashSessionId: session.id,
      customerId: c1.id,
      items: [{ productId: pTea.id, qtyMilli: 5000 }],
      payments: [{ method: 'cash', amountCents: 5000 }],
    });
    await service.voidSale(voided.sale.id, 'Duplicate');

    // Filters
    expect((await service.listCustomers({ search: '555222' })).map((c) => c.id)).toEqual([c1.id]);
    expect((await service.listCustomers({ search: 'igor' })).map((c) => c.id)).toEqual([c2.id]);
    expect((await service.listCustomers({ hasAvailableRewards: true })).map((c) => c.id)).toEqual([
      c1.id,
    ]);
    expect((await service.listCustomers({ birthdayMonth: 8 })).map((c) => c.id).sort()).toEqual(
      [c1.id, c2.id].sort(),
    );
    expect((await service.listCustomers({ whatsappOptInOnly: true })).length).toBe(2);

    const summaries = await service.listCustomers({ search: 'Helena' });
    expect(summaries[0].totalSpentCents).toBe(15000);
    expect(summaries[0].purchaseCount).toBe(2);
    expect(summaries[0].avgTicketCents).toBe(7500);

    const profile = await service.getCustomerProfile(c1.id);
    expect(profile).not.toBeNull();
    expect(profile?.totalSpentCents).toBe(15000);
    expect(profile?.purchaseCount).toBe(2);
    expect(profile?.avgTicketCents).toBe(7500);
    expect(profile?.recentSales).toHaveLength(2);
    expect(profile?.topProducts).toHaveLength(2);
    expect(profile?.topProducts[0].productId).toBe(pCoffee.id);
    expect(profile?.topProducts[0].totalQtyMilli).toBe(8000);
    expect(profile?.topProducts[0].totalSpentCents).toBe(12000);
    expect(profile?.loyaltyLedger.length).toBeGreaterThanOrEqual(4);
  });

  it('persists loyaltyConfig and merges defaults safely for legacy v4 store_settings JSON', async () => {
    const initial = await service.getStoreSettings();
    expect(initial.loyaltyConfig).toEqual(DEFAULT_LOYALTY_CONFIG);
    expect(initial).toEqual(DEFAULT_STORE_SETTINGS);

    const updated = await service.updateStoreSettings({
      loyaltyConfig: {
        enabled: true,
        spendThresholdCents: 15000,
        expirationDays: 90,
        defaultPhoneCountryCode: ' +1 ',
        messageTemplate: '  Hi {customerName}! {progress}/{threshold}  ',
        rewardProducts: [{ productId: 'prod-1', qtyMilli: 2000 }],
      },
    });
    expect(updated.loyaltyConfig).toEqual({
      enabled: true,
      spendThresholdCents: 15000,
      expirationDays: 90,
      defaultPhoneCountryCode: '+1',
      messageTemplate: 'Hi {customerName}! {progress}/{threshold}',
      rewardProducts: [{ productId: 'prod-1', qtyMilli: 2000 }],
    });

    // Legacy v4 JSON without loyaltyConfig
    const legacyV4Json = JSON.stringify({
      storeName: 'Legacy Shop',
      storeSubtitle: 'v4',
      logoDataUrl: null,
      themeColor: 'emerald',
      currencyCode: 'USD',
      currencyLocale: 'en-US',
      currencySymbol: null,
      language: 'en',
      paymentMethods: DEFAULT_STORE_SETTINGS.paymentMethods,
      dispatchConfig: DEFAULT_STORE_SETTINGS.dispatchConfig,
    });
    await db.execute(
      `INSERT INTO store_settings (key, value_json, updated_at)
       VALUES ('store_config', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`,
      [legacyV4Json, new Date().toISOString()],
    );

    const merged = await service.getStoreSettings();
    expect(merged.storeName).toBe('Legacy Shop');
    expect(merged.currencyCode).toBe('USD');
    expect(merged.loyaltyConfig).toEqual(DEFAULT_LOYALTY_CONFIG);
  });

  it('normalizes phones to E.164 using store currency default or explicit override', async () => {
    // Default currency is BRL -> +55
    const brLocal = await service.createCustomer({
      phone: '(11) 99999-8888',
      name: 'Maria BR',
    });
    expect(brLocal.phoneNormalized).toBe('5511999998888');

    // Lookup matches local, E.164 digits, and formatted '+' variants
    expect((await service.getCustomerByPhone('+55 11 99999-8888'))?.id).toBe(brLocal.id);
    expect((await service.getCustomerByPhone('5511999998888'))?.id).toBe(brLocal.id);
    expect((await service.getCustomerByPhone('11999998888'))?.id).toBe(brLocal.id);

    // Duplicate with explicit +55 is rejected
    await expect(
      service.createCustomer({ phone: '+55 11 99999-8888', name: 'Dup' }),
    ).rejects.toThrow(/already exists/i);

    // Switch store currency to CAD -> +1
    await service.updateStoreSettings({
      currencyCode: 'CAD',
      currencyLocale: 'en-CA',
      loyaltyConfig: {
        ...DEFAULT_LOYALTY_CONFIG,
        defaultPhoneCountryCode: null,
      },
    });

    const caLocal = await service.createCustomer({
      phone: '(416) 555-0199',
      name: 'Bob CA',
    });
    expect(caLocal.phoneNormalized).toBe('14165550199');
    expect((await service.getCustomerByPhone('+1 416 555-0199'))?.id).toBe(caLocal.id);

    // Explicit international number keeps its own country code under CAD default
    const intlUnderCa = await service.createCustomer({
      phone: '+55 11 98888-7777',
      name: 'Lucas Intl',
    });
    expect(intlUnderCa.phoneNormalized).toBe('5511988887777');
    expect((await service.getCustomerByPhone('+5511988887777'))?.id).toBe(intlUnderCa.id);

    // Explicit defaultPhoneCountryCode override (Portugal +351)
    await service.updateStoreSettings({
      loyaltyConfig: {
        ...DEFAULT_LOYALTY_CONFIG,
        defaultPhoneCountryCode: '351',
      },
    });
    const ptLocal = await service.createCustomer({
      phone: '912 345 678',
      name: 'Ana PT',
    });
    expect(ptLocal.phoneNormalized).toBe('351912345678');
    expect((await service.getCustomerByPhone('+351 912 345 678'))?.id).toBe(ptLocal.id);
  });
});
