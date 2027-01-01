import type { AuthService } from '@mercadin/auth';
import type { MercadinService } from '@mercadin/core';
import { z } from 'zod';
import { HttpError } from './security.js';

export const CORE_RPC_METHODS: ReadonlySet<string> = new Set([
  'createProduct',
  'updateProduct',
  'softDeleteProduct',
  'getProductById',
  'getProductBySku',
  'getProductByEan',
  'listProducts',
  'bulkImportProducts',
  'recordStockEntry',
  'recordStockAdjustment',
  'listStockLedger',
  'openCashSession',
  'getOpenCashSession',
  'recordCashMovement',
  'listCashMovements',
  'getCashSessionExpectedCents',
  'closeCashSession',
  'listCashSessions',
  'createSale',
  'updateSale',
  'markSaleReviewStatus',
  'voidSale',
  'listSales',
  'getSaleById',
  'createSavedPurchase',
  'updateSavedPurchase',
  'getSavedPurchase',
  'listSavedPurchases',
  'markSavedPurchaseSent',
  'discardSavedPurchase',
  'finalizeSavedPurchase',
  'getDailySummary',
  'createCustomer',
  'updateCustomer',
  'softDeleteCustomer',
  'getCustomerById',
  'getCustomerByPhone',
  'listCustomers',
  'getCustomerProfile',
  'adjustCustomerLoyalty',
  'listLoyaltyLedger',
  'redeemCustomerReward',
  'getStoreSettings',
  'updateStoreSettings',
]);

export const AUTH_RPC_METHODS: ReadonlySet<string> = new Set([
  'getAuthConfig',
  'verifyActorSession',
  'enableAuth',
  'disableAuth',
  'updateAuthSettings',
  'loginWithPassword',
  'loginWithPin',
  'loginWithBiometric',
  'recoverOwnerPassword',
  'verifySupervisorOverride',
  'listUsers',
  'createUser',
  'updateUser',
  'registerBiometric',
  'listBiometrics',
  'removeBiometric',
  'getRolePermissions',
  'updateRolePermissions',
  'hasPermission',
  'recordAuditLog',
  'listAuditLogs',
  'exportAuditLogsCsv',
]);

export const RpcRequestSchema = z.object({
  scope: z.enum(['core', 'auth']),
  method: z.string().min(1).max(64),
  args: z.array(z.unknown()).max(10).default([]),
});

export type RpcRequest = z.infer<typeof RpcRequestSchema>;

export async function executeRpcCall(params: {
  scope: 'core' | 'auth';
  method: string;
  args: unknown[];
  service: MercadinService;
  authService: AuthService | null;
}): Promise<unknown> {
  const { scope, method, args, service, authService } = params;

  if (scope === 'core') {
    if (!CORE_RPC_METHODS.has(method)) {
      throw new HttpError(400, `Unknown core RPC method: ${method}`);
    }
    const target = service as unknown as Record<string, unknown>;
    const fn = target[method];
    if (typeof fn !== 'function') {
      throw new HttpError(400, `Core RPC method is not callable: ${method}`);
    }
    return await (fn as (...callArgs: unknown[]) => Promise<unknown>).apply(service, args);
  }

  if (!authService) {
    throw new HttpError(503, 'Auth service is not configured on this server');
  }
  if (!AUTH_RPC_METHODS.has(method)) {
    throw new HttpError(400, `Unknown auth RPC method: ${method}`);
  }
  const target = authService as unknown as Record<string, unknown>;
  const fn = target[method];
  if (typeof fn !== 'function') {
    throw new HttpError(400, `Auth RPC method is not callable: ${method}`);
  }
  return await (fn as (...callArgs: unknown[]) => Promise<unknown>).apply(authService, args);
}
