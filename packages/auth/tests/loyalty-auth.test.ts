import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_LOYALTY_CONFIG,
  createMercadinService,
  runMigrations,
  type DbAdapter,
} from '@mercadin/core';
import { BetterSqlite3Adapter } from '@mercadin/core/node';
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  PermissionDeniedError,
  createAuthService,
  createGuardedMercadinService,
  runAuthMigrations,
  type AuthActor,
  type AuthService,
} from '../src/index.js';

function toActor(user: {
  id: string;
  username: string;
  displayName: string;
  role: 'owner' | 'manager' | 'staff';
}): AuthActor {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
  };
}

describe('loyalty & customers RBAC and guarded service', () => {
  let db: DbAdapter;
  let auth: AuthService;

  beforeEach(async () => {
    db = new BetterSqlite3Adapter(':memory:');
    await runMigrations(db);
    await runAuthMigrations(db);
    auth = createAuthService(db);
  });

  afterEach(async () => {
    await db.close();
  });

  it('registers customer & loyalty permissions in catalog and default role mappings', () => {
    const keys = ALL_PERMISSIONS.map((p) => p.key);
    expect(keys).toContain('customers.view');
    expect(keys).toContain('customers.manage');
    expect(keys).toContain('loyalty.adjust');

    const customerPerms = ALL_PERMISSIONS.filter((p) => p.category === 'customers');
    expect(customerPerms).toHaveLength(3);

    expect(DEFAULT_ROLE_PERMISSIONS.owner).toEqual(
      expect.arrayContaining(['customers.view', 'customers.manage', 'loyalty.adjust']),
    );
    expect(DEFAULT_ROLE_PERMISSIONS.manager).toEqual(
      expect.arrayContaining(['customers.view', 'customers.manage', 'loyalty.adjust']),
    );
    expect(DEFAULT_ROLE_PERMISSIONS.staff).toEqual(
      expect.arrayContaining(['customers.view', 'customers.manage']),
    );
    expect(DEFAULT_ROLE_PERMISSIONS.staff).not.toContain('loyalty.adjust');
  });

  it('passes all customer & loyalty methods through when auth is disabled', async () => {
    const core = createMercadinService(db);
    const guarded = createGuardedMercadinService(core, auth, () => null);

    const product = await guarded.createProduct({
      name: 'Café Espresso',
      priceCents: 1000,
      costCents: 300,
      stockMilli: 20000,
      unit: 'un',
    });

    await guarded.updateStoreSettings({
      loyaltyConfig: {
        ...DEFAULT_LOYALTY_CONFIG,
        enabled: true,
        spendThresholdCents: 5000,
        rewardProducts: [{ productId: product.id, qtyMilli: 1000 }],
      },
    });

    const customer = await guarded.createCustomer({
      phone: '(11) 99999-0001',
      name: 'Cliente Livre',
      whatsappOptIn: true,
    });
    const updated = await guarded.updateCustomer(customer.id, { name: 'Cliente Atualizado' });
    expect(updated.name).toBe('Cliente Atualizado');

    expect((await guarded.getCustomerById(customer.id))?.id).toBe(customer.id);
    expect((await guarded.getCustomerByPhone('11999990001'))?.id).toBe(customer.id);
    expect(await guarded.listCustomers()).toHaveLength(1);
    expect((await guarded.getCustomerProfile(customer.id))?.customer.id).toBe(customer.id);

    const adjusted = await guarded.adjustCustomerLoyalty({
      customerId: customer.id,
      rewardsDelta: 1,
      reason: 'Boas-vindas',
    });
    expect(adjusted.customer.loyaltyRewardsAvailable).toBe(1);
    expect(await guarded.listLoyaltyLedger({ customerId: customer.id })).toHaveLength(1);

    const session = await guarded.openCashSession({ openingFloatCents: 5000 });
    const redeemed = await guarded.redeemCustomerReward({
      cashSessionId: session.id,
      customerId: customer.id,
      productId: product.id,
    });
    expect(redeemed.sale.loyaltyRewardsRedeemed).toBe(1);

    await guarded.softDeleteCustomer(customer.id);
    expect(await guarded.getCustomerById(customer.id)).toBeNull();
    expect((await auth.listAuditLogs()).total).toBe(0);
  });

  it('allows staff to manage/read customers and redeem rewards, denies adjustCustomerLoyalty, and logs audit metadata', async () => {
    const core = createMercadinService(db);
    let currentActor: AuthActor | null = null;
    const guarded = createGuardedMercadinService(core, auth, () => currentActor);

    const { owner } = await auth.enableAuth({
      username: 'owner',
      displayName: 'Dono',
      password: 'ownerPassword',
    });
    const manager = await auth.createUser(toActor(owner), {
      username: 'gerente',
      displayName: 'Gerente',
      role: 'manager',
      password: 'managerPassword',
    });
    const staff = await auth.createUser(toActor(owner), {
      username: 'operador',
      displayName: 'Operador',
      role: 'staff',
      password: 'staffPassword',
    });

    // Setup product, loyalty config, and cash session as owner
    currentActor = toActor(owner);
    const product = await guarded.createProduct({
      name: 'Bolo Caseiro',
      priceCents: 2500,
      costCents: 900,
      stockMilli: 20000,
      unit: 'un',
    });
    await guarded.updateStoreSettings({
      loyaltyConfig: {
        ...DEFAULT_LOYALTY_CONFIG,
        enabled: true,
        spendThresholdCents: 5000,
        rewardProducts: [{ productId: product.id, qtyMilli: 1000 }],
      },
    });
    const session = await guarded.openCashSession({ openingFloatCents: 10000 });

    // Unauthenticated mutations are rejected
    currentActor = null;
    await expect(
      guarded.createCustomer({ phone: '11988887777', name: 'Sem Auth' }),
    ).rejects.toBeInstanceOf(PermissionDeniedError);

    // Staff can create, update, read customers
    currentActor = toActor(staff);
    const customer = await guarded.createCustomer({
      phone: '(11) 98888-7777',
      name: 'Maria',
      whatsappOptIn: true,
    });
    expect(customer.id).toBeTruthy();

    const updated = await guarded.updateCustomer(customer.id, {
      name: 'Maria Silva',
      whatsappOptIn: false,
    });
    expect(updated.name).toBe('Maria Silva');
    expect(updated.whatsappOptIn).toBe(false);

    expect((await guarded.getCustomerById(customer.id))?.id).toBe(customer.id);
    expect((await guarded.getCustomerByPhone('11988887777'))?.id).toBe(customer.id);
    expect(await guarded.listCustomers()).toHaveLength(1);
    expect((await guarded.getCustomerProfile(customer.id))?.customer.id).toBe(customer.id);
    expect(await guarded.listLoyaltyLedger({ customerId: customer.id })).toEqual([]);

    // Staff is DENIED manual loyalty adjustment
    await expect(
      guarded.adjustCustomerLoyalty({
        customerId: customer.id,
        spendDeltaCents: 1000,
        rewardsDelta: 1,
        reason: 'Tentativa staff',
      }),
    ).rejects.toMatchObject({
      name: 'PermissionDeniedError',
      requiredPermission: 'loyalty.adjust',
      actorRole: 'staff',
    });

    // Manager can adjust customer loyalty
    currentActor = toActor(manager);
    const mgrAdjust = await guarded.adjustCustomerLoyalty({
      customerId: customer.id,
      spendDeltaCents: 2000,
      rewardsDelta: 1,
      reason: 'Compensação pedido',
    });
    expect(mgrAdjust.customer.loyaltyProgressCents).toBe(2000);
    expect(mgrAdjust.customer.loyaltyRewardsAvailable).toBe(1);

    // Owner can adjust customer loyalty
    currentActor = toActor(owner);
    const ownerAdjust = await guarded.adjustCustomerLoyalty({
      customerId: customer.id,
      rewardsDelta: 1,
      reason: 'Bônus proprietário',
    });
    expect(ownerAdjust.customer.loyaltyRewardsAvailable).toBe(2);

    // Staff can redeem reward and create sale with customerId
    currentActor = toActor(staff);
    const redemption = await guarded.redeemCustomerReward({
      cashSessionId: session.id,
      customerId: customer.id,
      productId: product.id,
    });
    expect(redemption.sale.loyaltyRewardsRedeemed).toBe(1);

    const saleWithCustomer = await guarded.createSale({
      cashSessionId: session.id,
      customerId: customer.id,
      items: [
        { productId: product.id, qtyMilli: 1000 },
        { productId: product.id, qtyMilli: 1000, isLoyaltyReward: true },
      ],
      payments: [{ method: 'pix', amountCents: 2500 }],
    });
    expect(saleWithCustomer.sale.customerId).toBe(customer.id);
    expect(saleWithCustomer.sale.loyaltyRewardsRedeemed).toBe(1);

    // Staff can soft delete customer
    await guarded.softDeleteCustomer(customer.id);
    expect(await guarded.getCustomerById(customer.id)).toBeNull();

    // Verify audit logs
    const createdLogs = await auth.listAuditLogs({ action: 'customer.created' });
    expect(createdLogs.total).toBe(1);
    expect(createdLogs.items[0].entityType).toBe('customer');
    expect(createdLogs.items[0].entityId).toBe(customer.id);
    expect(JSON.parse(createdLogs.items[0].metadataJson ?? '{}')).toEqual({
      phone: customer.phone,
      name: 'Maria',
      whatsappOptIn: true,
    });

    const updatedLogs = await auth.listAuditLogs({ action: 'customer.updated' });
    expect(updatedLogs.total).toBe(1);
    expect(updatedLogs.items[0].entityType).toBe('customer');
    expect(updatedLogs.items[0].entityId).toBe(customer.id);
    expect(JSON.parse(updatedLogs.items[0].metadataJson ?? '{}')).toEqual({
      changedFields: ['name', 'whatsappOptIn'],
      whatsappOptIn: false,
    });

    const deletedLogs = await auth.listAuditLogs({ action: 'customer.deleted' });
    expect(deletedLogs.total).toBe(1);
    expect(deletedLogs.items[0].entityType).toBe('customer');
    expect(deletedLogs.items[0].entityId).toBe(customer.id);

    const adjustLogs = await auth.listAuditLogs({ action: 'loyalty.adjusted' });
    expect(adjustLogs.total).toBe(2);
    const mgrAdjustMeta = adjustLogs.items.find((l) => l.actorUsername === 'gerente');
    const ownerAdjustMeta = adjustLogs.items.find((l) => l.actorUsername === 'owner');
    expect(mgrAdjustMeta?.entityType).toBe('customer');
    expect(mgrAdjustMeta?.entityId).toBe(customer.id);
    expect(JSON.parse(mgrAdjustMeta?.metadataJson ?? '{}')).toEqual({
      spendDeltaCents: 2000,
      rewardsDelta: 1,
      reason: 'Compensação pedido',
    });
    expect(JSON.parse(ownerAdjustMeta?.metadataJson ?? '{}')).toEqual({
      spendDeltaCents: 0,
      rewardsDelta: 1,
      reason: 'Bônus proprietário',
    });

    const redeemedLogs = await auth.listAuditLogs({ action: 'loyalty.reward_redeemed' });
    expect(redeemedLogs.total).toBe(1);
    expect(redeemedLogs.items[0].entityType).toBe('sale');
    expect(redeemedLogs.items[0].entityId).toBe(redemption.sale.id);
    expect(JSON.parse(redeemedLogs.items[0].metadataJson ?? '{}')).toEqual({
      customerId: customer.id,
      productId: product.id,
      qtyMilli: null,
    });

    const saleLogs = await auth.listAuditLogs({ action: 'sale.created' });
    expect(saleLogs.total).toBe(1);
    expect(JSON.parse(saleLogs.items[0].metadataJson ?? '{}')).toMatchObject({
      customerId: customer.id,
      loyaltyRewardsRedeemed: 1,
    });
  });
});
