import type {
  AdjustCustomerLoyaltyInput,
  BulkImportProductsInput,
  BulkImportProductsResult,
  CashMovement,
  CashSession,
  CloseCashSessionInput,
  CreateCustomerInput,
  CreateProductInput,
  CreateSaleInput,
  CreateSaleResult,
  CreateSavedPurchaseInput,
  Customer,
  DispatchChannel,
  FinalizeSavedPurchaseInput,
  LoyaltyLedgerEntry,
  MercadinService,
  OpenCashSessionInput,
  Product,
  RecordCashMovementInput,
  RecordStockAdjustmentInput,
  RecordStockEntryInput,
  RedeemCustomerRewardInput,
  SaleReviewStatus,
  SaleWithDetails,
  SavedPurchaseWithItems,
  StockLedgerEntry,
  StoreSettings,
  UpdateCustomerInput,
  UpdateProductInput,
  UpdateSaleInput,
  UpdateSavedPurchaseInput,
} from '@mercadin/core';
import {
  PermissionDeniedError,
  type AuthActor,
  type AuthService,
  type AuthUser,
  type GuardedMercadinService,
  type Permission,
} from './types.js';

/**
 * Wraps a MercadinService to enforce RBAC permissions and append immutable audit logs
 * whenever auth is enabled. When auth is disabled (default opt-in state), calls pass
 * straight through without blocking.
 */
export function createGuardedMercadinService(
  coreService: MercadinService,
  authService: AuthService,
  getActor: () => AuthActor | null,
): GuardedMercadinService {
  async function guardMutation(permission: Permission): Promise<{
    enforced: boolean;
    actor: AuthActor | null;
  }> {
    const cfg = await authService.getAuthConfig();
    if (!cfg.enabled) {
      return { enforced: false, actor: null };
    }
    const actor = getActor();
    if (!actor) {
      throw new PermissionDeniedError(
        `Authentication required for permission: ${permission}`,
        permission,
        null,
      );
    }
    const allowed = await authService.hasPermission(actor.role, permission);
    if (!allowed) {
      throw new PermissionDeniedError(
        `Permission denied: ${permission}`,
        permission,
        actor.role,
      );
    }
    return { enforced: true, actor };
  }

  return {
    // -------------------------------------------------------------------------
    // Products (reads pass through; mutations guarded by products.manage)
    // -------------------------------------------------------------------------
    async createProduct(input: CreateProductInput): Promise<Product> {
      const { enforced, actor } = await guardMutation('products.manage');
      const product = await coreService.createProduct(input);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'product.created',
          entityType: 'product',
          entityId: product.id,
          metadata: {
            name: product.name,
            priceCents: product.priceCents,
            unit: product.unit,
          },
        });
      }
      return product;
    },

    async updateProduct(id: string, input: UpdateProductInput): Promise<Product> {
      const { enforced, actor } = await guardMutation('products.manage');
      const product = await coreService.updateProduct(id, input);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'product.updated',
          entityType: 'product',
          entityId: product.id,
          metadata: {
            name: product.name,
            changedFields: Object.keys(input),
          },
        });
      }
      return product;
    },

    async softDeleteProduct(id: string): Promise<void> {
      const { enforced, actor } = await guardMutation('products.manage');
      await coreService.softDeleteProduct(id);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'product.deleted',
          entityType: 'product',
          entityId: id,
        });
      }
    },

    getProductById: (id) => coreService.getProductById(id),
    getProductBySku: (sku) => coreService.getProductBySku(sku),
    getProductByEan: (ean) => coreService.getProductByEan(ean),
    listProducts: (options) => coreService.listProducts(options),

    async bulkImportProducts(input: BulkImportProductsInput): Promise<BulkImportProductsResult> {
      const { enforced, actor } = await guardMutation('products.manage');
      const result = await coreService.bulkImportProducts(input);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'product.bulk_imported',
          entityType: 'product',
          entityId: null,
          metadata: {
            conflictPolicy: input.conflictPolicy,
            created: result.created,
            updated: result.updated,
            skipped: result.skipped,
            errorCount: result.errors.length,
          },
        });
      }
      return result;
    },

    // -------------------------------------------------------------------------
    // Stock
    // -------------------------------------------------------------------------
    async recordStockEntry(input: RecordStockEntryInput): Promise<{
      product: Product;
      entry: StockLedgerEntry;
    }> {
      const { enforced, actor } = await guardMutation('stock.entry');
      const result = await coreService.recordStockEntry(input);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'stock.entry_recorded',
          entityType: 'stock_ledger',
          entityId: result.entry.id,
          metadata: {
            productId: input.productId,
            productName: result.product.name,
            qtyMilli: result.entry.qtyMilli,
            unitCostCents: input.unitCostCents,
          },
        });
      }
      return result;
    },

    async recordStockAdjustment(input: RecordStockAdjustmentInput): Promise<{
      product: Product;
      entry: StockLedgerEntry;
    }> {
      const { enforced, actor } = await guardMutation('stock.adjust');
      const result = await coreService.recordStockAdjustment(input);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'stock.adjusted',
          entityType: 'stock_ledger',
          entityId: result.entry.id,
          metadata: {
            productId: input.productId,
            productName: result.product.name,
            qtyDeltaMilli: input.qtyDeltaMilli,
            reason: input.reason,
          },
        });
      }
      return result;
    },

    listStockLedger: (options) => coreService.listStockLedger(options),

    // -------------------------------------------------------------------------
    // Cash Sessions
    // -------------------------------------------------------------------------
    async openCashSession(input: OpenCashSessionInput): Promise<CashSession> {
      const { enforced, actor } = await guardMutation('cash.open_close');
      const session = await coreService.openCashSession(input);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'cash.opened',
          entityType: 'cash_session',
          entityId: session.id,
          metadata: {
            openingFloatCents: session.openingFloatCents,
          },
        });
      }
      return session;
    },

    getOpenCashSession: () => coreService.getOpenCashSession(),

    async recordCashMovement(input: RecordCashMovementInput): Promise<CashMovement> {
      const { enforced, actor } = await guardMutation('cash.movements');
      const movement = await coreService.recordCashMovement(input);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'cash.movement_recorded',
          entityType: 'cash_movement',
          entityId: movement.id,
          metadata: {
            cashSessionId: movement.cashSessionId,
            type: movement.type,
            amountCents: movement.amountCents,
            reason: movement.reason,
          },
        });
      }
      return movement;
    },

    listCashMovements: (cashSessionId) => coreService.listCashMovements(cashSessionId),
    getCashSessionExpectedCents: (cashSessionId) =>
      coreService.getCashSessionExpectedCents(cashSessionId),

    async closeCashSession(input: CloseCashSessionInput): Promise<CashSession> {
      const { enforced, actor } = await guardMutation('cash.open_close');
      const session = await coreService.closeCashSession(input);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'cash.closed',
          entityType: 'cash_session',
          entityId: session.id,
          metadata: {
            expectedCashCents: session.expectedCashCents,
            countedCashCents: session.countedCashCents,
            differenceCents: session.differenceCents,
          },
        });
      }
      return session;
    },

    listCashSessions: (limit) => coreService.listCashSessions(limit),

    // -------------------------------------------------------------------------
    // Sales
    // -------------------------------------------------------------------------
    async createSale(input: CreateSaleInput): Promise<CreateSaleResult> {
      const { enforced, actor } = await guardMutation('pos.sell');
      const result = await coreService.createSale(input);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'sale.created',
          entityType: 'sale',
          entityId: result.sale.id,
          metadata: {
            cashSessionId: result.sale.cashSessionId,
            totalCents: result.sale.totalCents,
            itemCount: result.sale.items.length,
            paymentMethods: result.sale.payments.map((p) => p.method),
            customerId: result.sale.customerId ?? null,
            loyaltyRewardsRedeemed: result.sale.loyaltyRewardsRedeemed,
          },
        });
      }
      return result;
    },

    async voidSale(saleId: string, reason: string): Promise<SaleWithDetails> {
      const { enforced, actor } = await guardMutation('pos.void_sale');
      const sale = await coreService.voidSale(saleId, reason);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'sale.voided',
          entityType: 'sale',
          entityId: sale.id,
          metadata: {
            reason,
            totalCents: sale.totalCents,
          },
        });
      }
      return sale;
    },

    async voidSaleWithOverride(
      saleId: string,
      reason: string,
      authorizer: AuthUser,
    ): Promise<SaleWithDetails> {
      const cfg = await authService.getAuthConfig();
      if (!cfg.enabled) {
        return coreService.voidSale(saleId, reason);
      }

      if (!authorizer || !authorizer.isActive) {
        throw new PermissionDeniedError(
          'Active authorizer is required to void sale',
          'pos.void_sale',
          authorizer?.role ?? null,
        );
      }

      const users = await authService.listUsers({ includeInactive: true });
      const liveAuthorizer = users.find((u) => u.id === authorizer.id);
      if (!liveAuthorizer || !liveAuthorizer.isActive) {
        throw new PermissionDeniedError(
          'Active authorizer is required to void sale',
          'pos.void_sale',
          liveAuthorizer?.role ?? authorizer.role,
        );
      }

      const allowed = await authService.hasPermission(liveAuthorizer.role, 'pos.void_sale');
      if (!allowed) {
        throw new PermissionDeniedError(
          'Authorizer lacks permission: pos.void_sale',
          'pos.void_sale',
          liveAuthorizer.role,
        );
      }

      const actor = getActor();
      const sale = await coreService.voidSale(saleId, reason);

      await authService.recordAuditLog({
        actorUserId: actor?.id ?? null,
        actorUsername: actor?.username ?? null,
        actorRole: actor?.role ?? null,
        authorizerUserId: liveAuthorizer.id,
        authorizerUsername: liveAuthorizer.username,
        action: 'sale.voided',
        entityType: 'sale',
        entityId: sale.id,
        metadata: {
          reason,
          totalCents: sale.totalCents,
          override: true,
        },
      });

      return sale;
    },

    listSales: (options) => coreService.listSales(options),
    getSaleById: (saleId) => coreService.getSaleById(saleId),

    async updateSale(saleId: string, input: UpdateSaleInput): Promise<CreateSaleResult> {
      const { enforced, actor } = await guardMutation('pos.sell');
      const result = await coreService.updateSale(saleId, input);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'sale.updated',
          entityType: 'sale',
          entityId: result.sale.id,
          metadata: {
            totalCents: result.sale.totalCents,
            changedFields: Object.keys(input),
          },
        });
      }
      return result;
    },

    async markSaleReviewStatus(
      saleId: string,
      reviewStatus: SaleReviewStatus,
      sentVia?: DispatchChannel,
    ): Promise<SaleWithDetails> {
      const { enforced, actor } = await guardMutation('pos.sell');
      const sale = await coreService.markSaleReviewStatus(saleId, reviewStatus, sentVia);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'sale.review_status_updated',
          entityType: 'sale',
          entityId: sale.id,
          metadata: {
            reviewStatus,
            sentVia: sentVia ?? null,
          },
        });
      }
      return sale;
    },

    // -------------------------------------------------------------------------
    // Saved Purchases
    // -------------------------------------------------------------------------
    async createSavedPurchase(input: CreateSavedPurchaseInput): Promise<SavedPurchaseWithItems> {
      const { enforced, actor } = await guardMutation('pos.sell');
      const purchase = await coreService.createSavedPurchase(input);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'saved_purchase.created',
          entityType: 'saved_purchase',
          entityId: purchase.id,
          metadata: {
            label: purchase.label,
            totalCents: purchase.totalCents,
            itemCount: purchase.items.length,
          },
        });
      }
      return purchase;
    },

    async updateSavedPurchase(
      id: string,
      input: UpdateSavedPurchaseInput,
    ): Promise<SavedPurchaseWithItems> {
      const { enforced, actor } = await guardMutation('pos.sell');
      const purchase = await coreService.updateSavedPurchase(id, input);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'saved_purchase.updated',
          entityType: 'saved_purchase',
          entityId: purchase.id,
          metadata: {
            totalCents: purchase.totalCents,
            changedFields: Object.keys(input),
          },
        });
      }
      return purchase;
    },

    getSavedPurchase: (id) => coreService.getSavedPurchase(id),
    listSavedPurchases: (options) => coreService.listSavedPurchases(options),

    async markSavedPurchaseSent(
      id: string,
      sentVia: DispatchChannel,
    ): Promise<SavedPurchaseWithItems> {
      const { enforced, actor } = await guardMutation('pos.sell');
      const purchase = await coreService.markSavedPurchaseSent(id, sentVia);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'saved_purchase.sent',
          entityType: 'saved_purchase',
          entityId: purchase.id,
          metadata: {
            sentVia,
          },
        });
      }
      return purchase;
    },

    async discardSavedPurchase(id: string): Promise<SavedPurchaseWithItems> {
      const { enforced, actor } = await guardMutation('pos.sell');
      const purchase = await coreService.discardSavedPurchase(id);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'saved_purchase.discarded',
          entityType: 'saved_purchase',
          entityId: purchase.id,
        });
      }
      return purchase;
    },

    async finalizeSavedPurchase(
      id: string,
      input: FinalizeSavedPurchaseInput,
    ): Promise<CreateSaleResult> {
      const { enforced, actor } = await guardMutation('pos.sell');
      const result = await coreService.finalizeSavedPurchase(id, input);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'saved_purchase.finalized',
          entityType: 'saved_purchase',
          entityId: id,
          metadata: {
            saleId: result.sale.id,
            totalCents: result.sale.totalCents,
          },
        });
      }
      return result;
    },

    // -------------------------------------------------------------------------
    // Analytics
    // -------------------------------------------------------------------------
    getDailySummary: (dateIso) => coreService.getDailySummary(dateIso),

    // -------------------------------------------------------------------------
    // Customers & Loyalty
    // -------------------------------------------------------------------------
    async createCustomer(input: CreateCustomerInput): Promise<Customer> {
      const { enforced, actor } = await guardMutation('customers.manage');
      const customer = await coreService.createCustomer(input);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'customer.created',
          entityType: 'customer',
          entityId: customer.id,
          metadata: {
            phone: customer.phone,
            name: customer.name,
            whatsappOptIn: customer.whatsappOptIn,
          },
        });
      }
      return customer;
    },

    async updateCustomer(id: string, input: UpdateCustomerInput): Promise<Customer> {
      const { enforced, actor } = await guardMutation('customers.manage');
      const customer = await coreService.updateCustomer(id, input);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'customer.updated',
          entityType: 'customer',
          entityId: customer.id,
          metadata: {
            changedFields: Object.keys(input),
            whatsappOptIn: customer.whatsappOptIn,
          },
        });
      }
      return customer;
    },

    async softDeleteCustomer(id: string): Promise<void> {
      const { enforced, actor } = await guardMutation('customers.manage');
      await coreService.softDeleteCustomer(id);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'customer.deleted',
          entityType: 'customer',
          entityId: id,
        });
      }
    },

    getCustomerById: (id) => coreService.getCustomerById(id),
    getCustomerByPhone: (phone) => coreService.getCustomerByPhone(phone),
    listCustomers: (options) => coreService.listCustomers(options),
    getCustomerProfile: (customerId) => coreService.getCustomerProfile(customerId),

    async adjustCustomerLoyalty(input: AdjustCustomerLoyaltyInput): Promise<{
      customer: Customer;
      entry: LoyaltyLedgerEntry;
    }> {
      const { enforced, actor } = await guardMutation('loyalty.adjust');
      const result = await coreService.adjustCustomerLoyalty(input);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'loyalty.adjusted',
          entityType: 'customer',
          entityId: result.customer.id,
          metadata: {
            spendDeltaCents: input.spendDeltaCents ?? 0,
            rewardsDelta: input.rewardsDelta ?? 0,
            reason: input.reason,
          },
        });
      }
      return result;
    },

    listLoyaltyLedger: (options) => coreService.listLoyaltyLedger(options),

    async redeemCustomerReward(input: RedeemCustomerRewardInput): Promise<CreateSaleResult> {
      const { enforced, actor } = await guardMutation('pos.sell');
      const result = await coreService.redeemCustomerReward(input);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'loyalty.reward_redeemed',
          entityType: 'sale',
          entityId: result.sale.id,
          metadata: {
            customerId: input.customerId,
            productId: input.productId,
            qtyMilli: input.qtyMilli ?? null,
          },
        });
      }
      return result;
    },

    // -------------------------------------------------------------------------
    // Store Settings
    // -------------------------------------------------------------------------
    getStoreSettings: () => coreService.getStoreSettings(),

    async updateStoreSettings(patch: Partial<StoreSettings>): Promise<StoreSettings> {
      const { enforced, actor } = await guardMutation('admin.settings');
      const settings = await coreService.updateStoreSettings(patch);
      if (enforced && actor) {
        await authService.recordAuditLog({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'settings.updated',
          entityType: 'store_settings',
          entityId: 'store_config',
          metadata: {
            changedKeys: Object.keys(patch),
          },
        });
      }
      return settings;
    },
  };
}
