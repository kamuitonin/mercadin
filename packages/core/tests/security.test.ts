import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_DISPATCH_CONFIG,
  DEFAULT_STORE_SETTINGS,
  MAX_BULK_IMPORT_ROWS,
  MAX_CASH_CENTS,
  MAX_CASH_MOVEMENTS_PER_SESSION_HOUR,
  MAX_LOYALTY_ADJUST_REWARDS_DELTA,
  MAX_LOYALTY_ADJUST_SPEND_DELTA_CENTS,
  MAX_QTY_MILLI,
  MAX_UNIT_PRICE_CENTS,
  buildImportPreview,
  calculateLineTaxCents,
  calculateLineTotalCents,
  calculateWeightedAverageCostCents,
  convertPackageToMilli,
  createMercadinService,
  exportProductsToCsv,
  parseCsvText,
  runMigrations,
  type MercadinService,
} from '../src/index.js';
import { BetterSqlite3Adapter } from '../src/node.js';

describe('@mercadin/core security hardening', () => {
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

  describe('webhook URL SSRF validation (X-96ff1ff226)', () => {
    const blockedUrls = [
      'ftp://hooks.example.com/hook',
      'javascript:alert(1)',
      'file:///etc/passwd',
      'data:text/plain,hello',
      'https://user:pass@hooks.example.com/hook',
      'http://admin@hooks.example.com/hook',
      'http://localhost:8080/admin',
      'http://api.localhost/hook',
      'http://127.0.0.1/hook',
      'http://127.255.255.254/hook',
      'http://127.1/hook',
      'http://2130706433/hook',
      'http://0x7f000001/hook',
      'http://0.0.0.0/hook',
      'http://10.0.0.1/hook',
      'http://100.64.0.1/hook',
      'http://172.16.0.1/hook',
      'http://172.31.255.254/hook',
      'http://192.168.1.1/hook',
      'http://169.254.169.254/latest/meta-data/',
      'http://192.0.0.1/hook',
      'http://198.18.0.1/hook',
      'http://224.0.0.1/hook',
      'http://240.0.0.1/hook',
      'http://[::1]/hook',
      'http://[::]/hook',
      'http://[fc00::1]/hook',
      'http://[fd12:3456::1]/hook',
      'http://[fe80::1]/hook',
      'http://[ff02::1]/hook',
      'http://[::ffff:127.0.0.1]/hook',
      'http://[::ffff:169.254.169.254]/hook',
      'http://[::ffff:10.0.0.1]/hook',
      'http://[::ffff:192.168.1.1]/hook',
      'http://[64:ff9b::169.254.169.254]/hook',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://metadata.goog/hook',
      'http://printer.local/hook',
      'http://service.internal/hook',
      'http://localhost./hook',
      'not-a-valid-url',
    ];

    it.each(blockedUrls)('rejects unsafe webhook URL: %s', async (url) => {
      await expect(
        service.updateStoreSettings({
          dispatchConfig: { ...DEFAULT_DISPATCH_CONFIG, webhookUrl: url },
        }),
      ).rejects.toThrow(/webhook url/i);
    });

    it('allows public http/https webhook URLs and clearing to null', async () => {
      const saved = await service.updateStoreSettings({
        dispatchConfig: {
          ...DEFAULT_DISPATCH_CONFIG,
          webhookUrl: 'https://hooks.example.com/mercadin',
        },
      });
      expect(saved.dispatchConfig.webhookUrl).toBe('https://hooks.example.com/mercadin');

      const pub172 = await service.updateStoreSettings({
        dispatchConfig: {
          ...DEFAULT_DISPATCH_CONFIG,
          webhookUrl: 'http://172.32.0.1:8080/hook',
        },
      });
      expect(pub172.dispatchConfig.webhookUrl).toBe('http://172.32.0.1:8080/hook');

      const cleared = await service.updateStoreSettings({
        dispatchConfig: { ...DEFAULT_DISPATCH_CONFIG, webhookUrl: '   ' },
      });
      expect(cleared.dispatchConfig.webhookUrl).toBeNull();
    });

    it('does not crash getStoreSettings when reading a legacy stored URL', async () => {
      await db.execute(
        `INSERT INTO store_settings (key, value_json, updated_at)
         VALUES ('store_config', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`,
        [
          JSON.stringify({
            ...DEFAULT_STORE_SETTINGS,
            dispatchConfig: {
              ...DEFAULT_DISPATCH_CONFIG,
              webhookUrl: 'http://localhost:9999/legacy',
            },
          }),
          new Date().toISOString(),
        ],
      );
      const settings = await service.getStoreSettings();
      expect(settings.dispatchConfig.webhookUrl).toBe('http://localhost:9999/legacy');
      const renamed = await service.updateStoreSettings({ storeName: 'Renamed Store' });
      expect(renamed.storeName).toBe('Renamed Store');
    });
  });

  describe('loyalty reward validation bypass (X-1dce266d69)', () => {
    it('rejects unconfigured reward products, mismatched qtyMilli, and reward items in updateSale/saved purchases', async () => {
      const paid = await service.createProduct({
        name: 'Expensive Wine',
        priceCents: 15000,
        stockMilli: 10000,
        unit: 'un',
      });
      const gift = await service.createProduct({
        name: 'Cookie',
        priceCents: 500,
        stockMilli: 10000,
        unit: 'un',
      });
      await service.updateStoreSettings({
        loyaltyConfig: {
          enabled: true,
          spendThresholdCents: 10000,
          expirationDays: null,
          defaultPhoneCountryCode: '55',
          rewardProducts: [{ productId: gift.id, qtyMilli: 1000 }],
        },
      });
      const customer = await service.createCustomer({ phone: '11999990001', name: 'Alice' });
      await service.adjustCustomerLoyalty({
        customerId: customer.id,
        rewardsDelta: 2,
        reason: 'Grant',
      });
      const session = await service.openCashSession({ openingFloatCents: 0 });

      // Arbitrary product marked as reward -> rejected
      await expect(
        service.createSale({
          cashSessionId: session.id,
          customerId: customer.id,
          items: [{ productId: paid.id, qtyMilli: 1000, isLoyaltyReward: true }],
          payments: [],
        }),
      ).rejects.toThrow(/not configured as a loyalty reward/i);

      // Configured reward product with wrong quantity -> rejected
      await expect(
        service.createSale({
          cashSessionId: session.id,
          customerId: customer.id,
          items: [{ productId: gift.id, qtyMilli: 2000, isLoyaltyReward: true }],
          payments: [],
        }),
      ).rejects.toThrow(/does not match configured reward quantity/i);

      // Reward item in saved purchase -> rejected
      await expect(
        service.createSavedPurchase({
          items: [{ productId: gift.id, qtyMilli: 1000, isLoyaltyReward: true }],
        }),
      ).rejects.toThrow(/only permitted when creating a sale/i);

      // Reward item in updateSale -> rejected
      const sale = await service.createSale({
        cashSessionId: session.id,
        items: [{ productId: gift.id, qtyMilli: 1000 }],
        payments: [{ method: 'cash', amountCents: 500 }],
      });
      await expect(
        service.updateSale(sale.sale.id, {
          items: [{ productId: gift.id, qtyMilli: 1000, isLoyaltyReward: true }],
          payments: [],
        }),
      ).rejects.toThrow(/only permitted when creating a sale/i);

      // Valid configured reward succeeds
      const valid = await service.createSale({
        cashSessionId: session.id,
        customerId: customer.id,
        items: [{ productId: gift.id, qtyMilli: 1000, isLoyaltyReward: true }],
        payments: [],
      });
      expect(valid.sale.totalCents).toBe(0);
      expect(valid.sale.loyaltyRewardsRedeemed).toBe(1);
    });
  });

  describe('CSV resource limits & formula escaping (F-84a25660eb)', () => {
    it('enforces maxBytes, maxRows, maxColumns, and maxFieldLength in parseCsvText and buildImportPreview', () => {
      expect(() => parseCsvText('a,b\n1,2', { maxBytes: 5 })).toThrow(/maximum allowed size/i);
      expect(() => parseCsvText('a,b\n1,2\n3,4\n5,6', { maxRows: 2 })).toThrow(
        /maximum allowed row count/i,
      );
      expect(() => parseCsvText('a,b,c,d\n1,2,3,4', { maxColumns: 3 })).toThrow(
        /maximum allowed column count/i,
      );
      expect(() => parseCsvText('a\n1234567890', { maxFieldLength: 5 })).toThrow(
        /maximum allowed length/i,
      );

      expect(() =>
        buildImportPreview(
          {
            delimiter: ',',
            headers: ['name', 'price'],
            rows: [
              { name: 'A', price: '10' },
              { name: 'B', price: '20' },
            ],
          },
          { preset: 'generic', mapping: { name: 'name', price: 'price' }, maxRows: 1 },
        ),
      ).toThrow(/maximum allowed row count/i);
    });

    it('neutralizes leading-whitespace CSV formula payloads', () => {
      const exported = exportProductsToCsv(
        [
          {
            name: '  =SUM(1,1)',
            sku: ' @cmd',
            ean: null,
            priceCents: 100,
            costCents: 50,
            stockMilli: 1000,
            unit: 'un',
            minStockMilli: 0,
            isFavorite: false,
            imageUrl: null,
          },
        ],
        ';',
      );
      expect(exported).toContain("'  =SUM(1,1)");
      expect(exported).toContain("' @cmd");
    });
  });

  describe('bulkImportProducts row limit and bounds (X-2892c0c1d3 / X-1ac5e2df74)', () => {
    it('rejects batches exceeding MAX_BULK_IMPORT_ROWS and flags oversized per-row values', async () => {
      const tooMany = Array.from({ length: MAX_BULK_IMPORT_ROWS + 1 }, (_, i) => ({
        name: `Item ${i}`,
        priceCents: 100,
      }));
      await expect(
        service.bulkImportProducts({ conflictPolicy: 'upsert', rows: tooMany }),
      ).rejects.toThrow(/maximum allowed row count/i);

      const res = await service.bulkImportProducts({
        conflictPolicy: 'upsert',
        rows: [
          { name: 'Too Expensive', priceCents: MAX_UNIT_PRICE_CENTS + 1 },
          { name: 'Too Costly', priceCents: 100, costCents: MAX_UNIT_PRICE_CENTS + 1 },
          { name: 'Too Much Stock', priceCents: 100, stockMilli: MAX_QTY_MILLI + 1 },
          { name: 'Too Much Min', priceCents: 100, minStockMilli: MAX_QTY_MILLI + 1 },
          { name: 'Valid Item', sku: 'OK-1', priceCents: 500 },
        ],
      });
      expect(res.created).toBe(1);
      expect(res.errors.map((e) => e.rowIndex)).toEqual([0, 1, 2, 3]);
    });
  });

  describe('review status state machine (X-69c641c237)', () => {
    it('prevents creating directly as sent and blocks backwards transitions', async () => {
      const product = await service.createProduct({
        name: 'Milk',
        priceCents: 600,
        stockMilli: 10000,
        unit: 'un',
      });
      const session = await service.openCashSession({ openingFloatCents: 0 });

      await expect(
        service.createSale({
          cashSessionId: session.id,
          items: [{ productId: product.id, qtyMilli: 1000 }],
          payments: [{ method: 'cash', amountCents: 600 }],
          reviewStatus: 'sent',
        }),
      ).rejects.toThrow(/reviewStatus "sent"/i);

      const { sale } = await service.createSale({
        cashSessionId: session.id,
        items: [{ productId: product.id, qtyMilli: 1000 }],
        payments: [{ method: 'cash', amountCents: 600 }],
      });
      await service.markSaleReviewStatus(sale.id, 'validated');

      await expect(service.markSaleReviewStatus(sale.id, 'pending_review')).rejects.toThrow(
        /transition/i,
      );
      await expect(
        service.updateSale(sale.id, { reviewStatus: 'pending_review' }),
      ).rejects.toThrow(/transition/i);

      await service.markSaleReviewStatus(sale.id, 'sent', 'email');
      await expect(service.markSaleReviewStatus(sale.id, 'validated')).rejects.toThrow(
        /transition/i,
      );
      await expect(service.markSaleReviewStatus(sale.id, 'pending_review')).rejects.toThrow(
        /transition/i,
      );

      // Idempotent re-send is allowed
      const resent = await service.markSaleReviewStatus(sale.id, 'sent', 'whatsapp');
      expect(resent.sentVia).toBe('whatsapp');
    });
  });

  describe('loyalty expiration, adjustments, voidSale & soft-delete tombstones (F-0ee3c1533d / F-201d8be925 / X-7444ac9681 / X-9dd2b5c3f5 / X-f4250b9b41)', () => {
    it('enforces upper bounds on adjustCustomerLoyalty', async () => {
      const customer = await service.createCustomer({ phone: '11999990002', name: 'Bob' });
      await expect(
        service.adjustCustomerLoyalty({
          customerId: customer.id,
          spendDeltaCents: MAX_LOYALTY_ADJUST_SPEND_DELTA_CENTS + 1,
          reason: 'Too big',
        }),
      ).rejects.toThrow(/maximum allowed magnitude/i);
      await expect(
        service.adjustCustomerLoyalty({
          customerId: customer.id,
          rewardsDelta: MAX_LOYALTY_ADJUST_REWARDS_DELTA + 1,
          reason: 'Too many rewards',
        }),
      ).rejects.toThrow(/maximum allowed magnitude/i);
    });

    it('creates only one expiration entry under concurrent reads', async () => {
      await service.updateStoreSettings({
        loyaltyConfig: {
          enabled: true,
          spendThresholdCents: 10000,
          expirationDays: 30,
          defaultPhoneCountryCode: '55',
          rewardProducts: [],
        },
      });
      const customer = await service.createCustomer({ phone: '11999990003', name: 'Carol' });
      await service.adjustCustomerLoyalty({
        customerId: customer.id,
        spendDeltaCents: 5000,
        rewardsDelta: 1,
        reason: 'Seed',
      });
      const staleDate = new Date(Date.now() - 45 * 86_400_000).toISOString();
      await db.execute(
        'UPDATE customers SET last_purchase_at = ?, created_at = ? WHERE id = ?',
        [staleDate, staleDate, customer.id],
      );

      await Promise.all([
        service.getCustomerById(customer.id),
        service.getCustomerById(customer.id),
        service.listCustomers(),
      ]);

      const ledger = await service.listLoyaltyLedger({ customerId: customer.id });
      const expirations = ledger.filter((e) => e.type === 'expiration');
      expect(expirations).toHaveLength(1);
    });

    it('voidSale does not revive expired loyalty or mutate soft-deleted customers, and records actualUnlockedReversed', async () => {
      const product = await service.createProduct({
        name: 'Beans',
        priceCents: 10000,
        stockMilli: 10000,
        unit: 'un',
      });
      const gift = await service.createProduct({
        name: 'Candy',
        priceCents: 500,
        stockMilli: 10000,
        unit: 'un',
      });
      await service.updateStoreSettings({
        loyaltyConfig: {
          enabled: true,
          spendThresholdCents: 10000,
          expirationDays: 30,
          defaultPhoneCountryCode: '55',
          rewardProducts: [{ productId: gift.id, qtyMilli: 1000 }],
        },
      });
      const session = await service.openCashSession({ openingFloatCents: 0 });
      const c1 = await service.createCustomer({ phone: '11999990004', name: 'Dan' });
      // Sale unlocks 3 rewards (30000 / 10000)
      const s1 = await service.createSale({
        cashSessionId: session.id,
        customerId: c1.id,
        items: [{ productId: product.id, qtyMilli: 3000 }],
        payments: [{ method: 'cash', amountCents: 30000 }],
      });
      // Redeem 2 rewards -> 1 available left
      await service.redeemCustomerReward({
        customerId: c1.id,
        cashSessionId: session.id,
        productId: gift.id,
      });
      await service.redeemCustomerReward({
        customerId: c1.id,
        cashSessionId: session.id,
        productId: gift.id,
      });

      // Void s1: only 1 reward is available to reverse, so ledger must record -1 (not -3)
      await service.voidSale(s1.sale.id, 'Refund');
      const ledger = await service.listLoyaltyLedger({ customerId: c1.id });
      const unlockReversal = ledger.find(
        (e) =>
          e.saleId === s1.sale.id &&
          e.type === 'reversal' &&
          e.reason?.includes('unlocked'),
      );
      expect(unlockReversal?.rewardsDelta).toBe(-1);

      // Expired customer must not have loyalty revived on voidSale
      const c2 = await service.createCustomer({ phone: '11999990005', name: 'Eve' });
      const s2 = await service.createSale({
        cashSessionId: session.id,
        customerId: c2.id,
        items: [{ productId: product.id, qtyMilli: 1000 }],
        payments: [{ method: 'cash', amountCents: 10000 }],
      });
      const oldDate = new Date(Date.now() - 40 * 86_400_000).toISOString();
      await db.execute('UPDATE customers SET last_purchase_at = ?, created_at = ? WHERE id = ?', [
        oldDate,
        oldDate,
        c2.id,
      ]);
      await service.voidSale(s2.sale.id, 'Late void');
      const c2After = await service.getCustomerById(c2.id);
      expect(c2After?.loyaltyProgressCents).toBe(0);
      expect(c2After?.loyaltyRewardsAvailable).toBe(0);

      // Soft-deleted customer must not be mutated or expose loyalty ledger
      const c3 = await service.createCustomer({ phone: '11999990006', name: 'Frank' });
      const s3 = await service.createSale({
        cashSessionId: session.id,
        customerId: c3.id,
        items: [{ productId: product.id, qtyMilli: 1000 }],
        payments: [{ method: 'cash', amountCents: 10000 }],
      });
      await service.softDeleteCustomer(c3.id);
      const beforeRow = await db.queryOne<{ updated_at: string }>(
        'SELECT updated_at FROM customers WHERE id = ?',
        [c3.id],
      );
      await service.voidSale(s3.sale.id, 'Post-delete void');
      const afterRow = await db.queryOne<{ updated_at: string }>(
        'SELECT updated_at FROM customers WHERE id = ?',
        [c3.id],
      );
      expect(afterRow?.updated_at).toBe(beforeRow?.updated_at);
      expect(await service.listLoyaltyLedger({ customerId: c3.id })).toEqual([]);
      expect(await service.listLoyaltyLedger()).not.toEqual(
        expect.arrayContaining([expect.objectContaining({ customerId: c3.id })]),
      );
      expect(await service.getCustomerProfile(c3.id)).toBeNull();
    });
  });

  describe('cash session snapshot, rate limit & payment method allow-list (X-d50c81f3ee / F-9e9ff2e911 / F-2e0363271d)', () => {
    it('snapshots cash drawer methods at session open so mid-session settings changes do not alter expected cash', async () => {
      const product = await service.createProduct({
        name: 'Bread',
        priceCents: 1000,
        stockMilli: 10000,
        unit: 'un',
      });
      const session = await service.openCashSession({ openingFloatCents: 5000 });
      await service.createSale({
        cashSessionId: session.id,
        items: [{ productId: product.id, qtyMilli: 1000 }],
        payments: [{ method: 'cash', amountCents: 1000 }],
      });
      expect(await service.getCashSessionExpectedCents(session.id)).toBe(6000);

      // Admin disables isCashDrawer on 'cash' mid-session
      await service.updateStoreSettings({
        paymentMethods: DEFAULT_STORE_SETTINGS.paymentMethods.map((m) =>
          m.id === 'cash' ? { ...m, isCashDrawer: false } : m,
        ),
      });

      // Expected cash for this open session MUST still include cash sales
      expect(await service.getCashSessionExpectedCents(session.id)).toBe(6000);
      const closed = await service.closeCashSession({
        cashSessionId: session.id,
        countedCashCents: 6000,
      });
      expect(closed.expectedCashCents).toBe(6000);
      expect(closed.differenceCents).toBe(0);
    });

    it('rejects unknown payment methods in sales', async () => {
      const product = await service.createProduct({
        name: 'Water',
        priceCents: 300,
        stockMilli: 10000,
        unit: 'un',
      });
      const session = await service.openCashSession({ openingFloatCents: 0 });
      await expect(
        service.createSale({
          cashSessionId: session.id,
          items: [{ productId: product.id, qtyMilli: 1000 }],
          payments: [{ method: 'crypto_fake', amountCents: 300 }],
        }),
      ).rejects.toThrow(/invalid payment method/i);
    });

    it('rate-limits cash movement recording per session per hour', async () => {
      const session = await service.openCashSession({ openingFloatCents: 1000 });
      for (let i = 0; i < MAX_CASH_MOVEMENTS_PER_SESSION_HOUR; i++) {
        await service.recordCashMovement({
          cashSessionId: session.id,
          type: 'reforco',
          amountCents: 100,
          reason: `Move ${i}`,
        });
      }
      await expect(
        service.recordCashMovement({
          cashSessionId: session.id,
          type: 'reforco',
          amountCents: 100,
          reason: 'Too many',
        }),
      ).rejects.toThrow(/rate limit/i);
    });
  });

  describe('soft-deleted product protection, updateSale validation & integer bounds (F-0b22a67602 / F-8fd88f4a36 / F-344e3b7579 / X-8a13ef1206 / X-564dfa8649 / X-cdddadf367 / X-6f53017e54 / X-802793c22d)', () => {
    it('does not alter stock of soft-deleted products on voidSale or updateSale', async () => {
      const p1 = await service.createProduct({
        name: 'Old Soda',
        priceCents: 500,
        stockMilli: 10000,
        unit: 'un',
      });
      const p2 = await service.createProduct({
        name: 'New Soda',
        priceCents: 500,
        stockMilli: 10000,
        unit: 'un',
      });
      const session = await service.openCashSession({ openingFloatCents: 0 });
      const s1 = await service.createSale({
        cashSessionId: session.id,
        items: [{ productId: p1.id, qtyMilli: 2000 }],
        payments: [{ method: 'cash', amountCents: 1000 }],
      });
      const s2 = await service.createSale({
        cashSessionId: session.id,
        items: [{ productId: p1.id, qtyMilli: 1000 }],
        payments: [{ method: 'cash', amountCents: 500 }],
      });

      await service.softDeleteProduct(p1.id);
      const before = await db.queryOne<{ stock_milli: number }>(
        'SELECT stock_milli FROM products WHERE id = ?',
        [p1.id],
      );

      await service.updateSale(s1.sale.id, {
        items: [{ productId: p2.id, qtyMilli: 2000 }],
        payments: [{ method: 'cash', amountCents: 1000 }],
      });
      await service.voidSale(s2.sale.id, 'Cancel');

      const after = await db.queryOne<{ stock_milli: number }>(
        'SELECT stock_milli FROM products WHERE id = ?',
        [p1.id],
      );
      expect(after?.stock_milli).toBe(before?.stock_milli);
    });

    it('validates email format and field lengths on updateSale', async () => {
      const p = await service.createProduct({
        name: 'Soap',
        priceCents: 400,
        stockMilli: 10000,
        unit: 'un',
      });
      const session = await service.openCashSession({ openingFloatCents: 0 });
      const { sale } = await service.createSale({
        cashSessionId: session.id,
        items: [{ productId: p.id, qtyMilli: 1000 }],
        payments: [{ method: 'cash', amountCents: 400 }],
      });

      await expect(
        service.updateSale(sale.id, { customerEmail: 'not-an-email' }),
      ).rejects.toThrow(/invalid email/i);
      await expect(
        service.updateSale(sale.id, { customerName: 'x'.repeat(201) }),
      ).rejects.toThrow(/maximum length/i);
      await expect(
        service.updateSale(sale.id, { customerPhone: '1'.repeat(51) }),
      ).rejects.toThrow(/maximum length/i);
      await expect(
        service.updateSale(sale.id, { notes: 'n'.repeat(2001) }),
      ).rejects.toThrow(/maximum length/i);
    });

    it('protects against integer overflow in utils and service upper bounds', async () => {
      expect(() => convertPackageToMilli(1e12, 1e6)).toThrow(/safe integer/i);
      expect(
        calculateWeightedAverageCostCents(1_000_000_000, 100_000_000, 1_000_000_000, 200_000_000),
      ).toBe(150_000_000);
      expect(calculateLineTotalCents(1_000_000_000, 100_000_000)).toBe(100_000_000_000_000);
      expect(calculateLineTaxCents(100_000_000_000_000, true, 1300)).toBe(13_000_000_000_000);

      await expect(
        service.createProduct({
          name: 'Huge',
          priceCents: MAX_UNIT_PRICE_CENTS + 1,
          unit: 'un',
        }),
      ).rejects.toThrow(/maximum allowed magnitude/i);
      await expect(
        service.openCashSession({ openingFloatCents: MAX_CASH_CENTS + 1 }),
      ).rejects.toThrow(/maximum allowed magnitude/i);
    });
  });
});
