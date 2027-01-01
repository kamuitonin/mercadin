import type { MercadinService, SaleWithDetails } from '@mercadin/core';

export type UserRole = 'owner' | 'manager' | 'staff';

export type Permission =
  | 'pos.sell'
  | 'pos.void_sale'
  | 'cash.open_close'
  | 'cash.movements'
  | 'products.view'
  | 'products.view_cost'
  | 'products.manage'
  | 'stock.entry'
  | 'stock.adjust'
  | 'ai.entry'
  | 'summary.view_sales'
  | 'summary.view_profit'
  | 'customers.view'
  | 'customers.manage'
  | 'loyalty.adjust'
  | 'admin.settings'
  | 'admin.users'
  | 'admin.permissions'
  | 'audit.view'
  | 'audit.export';

export type PermissionCategory =
  | 'pos'
  | 'cash'
  | 'products'
  | 'stock'
  | 'ai'
  | 'summary'
  | 'customers'
  | 'admin'
  | 'audit';

export interface PermissionMeta {
  key: Permission;
  category: PermissionCategory;
  ownerLocked?: boolean;
}

/**
 * Permissions that can never be removed from the 'owner' role so the store
 * cannot permanently lock itself out of administration or auditability.
 */
export const OWNER_LOCKED_PERMISSIONS: readonly Permission[] = [
  'admin.users',
  'admin.permissions',
  'admin.settings',
  'audit.view',
  'audit.export',
] as const;

/**
 * Ordered permission catalog with category metadata for rendering the RBAC matrix UI.
 */
export const ALL_PERMISSIONS: readonly PermissionMeta[] = [
  { key: 'pos.sell', category: 'pos' },
  { key: 'pos.void_sale', category: 'pos' },
  { key: 'cash.open_close', category: 'cash' },
  { key: 'cash.movements', category: 'cash' },
  { key: 'products.view', category: 'products' },
  { key: 'products.view_cost', category: 'products' },
  { key: 'products.manage', category: 'products' },
  { key: 'stock.entry', category: 'stock' },
  { key: 'stock.adjust', category: 'stock' },
  { key: 'ai.entry', category: 'ai' },
  { key: 'summary.view_sales', category: 'summary' },
  { key: 'summary.view_profit', category: 'summary' },
  { key: 'customers.view', category: 'customers' },
  { key: 'customers.manage', category: 'customers' },
  { key: 'loyalty.adjust', category: 'customers' },
  { key: 'admin.settings', category: 'admin', ownerLocked: true },
  { key: 'admin.users', category: 'admin', ownerLocked: true },
  { key: 'admin.permissions', category: 'admin', ownerLocked: true },
  { key: 'audit.view', category: 'audit', ownerLocked: true },
  { key: 'audit.export', category: 'audit', ownerLocked: true },
] as const;

export const VALID_PERMISSION_SET: ReadonlySet<Permission> = new Set<Permission>(
  ALL_PERMISSIONS.map((p) => p.key),
);

export const DEFAULT_ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  owner: ALL_PERMISSIONS.map((p) => p.key),
  manager: [
    'pos.sell',
    'pos.void_sale',
    'cash.open_close',
    'cash.movements',
    'products.view',
    'products.view_cost',
    'products.manage',
    'stock.entry',
    'stock.adjust',
    'ai.entry',
    'summary.view_sales',
    'summary.view_profit',
    'customers.view',
    'customers.manage',
    'loyalty.adjust',
    'audit.view',
  ],
  staff: ['pos.sell', 'cash.open_close', 'products.view', 'customers.view', 'customers.manage'],
};

export type RolePermissionsMap = Record<UserRole, Permission[]>;

export interface AuthConfig {
  enabled: boolean;
  autoLockMinutes: number;
  hasOwner: boolean;
}

/**
 * Safe user projection returned to UI and callers. Never exposes password/PIN hashes or salts.
 */
export type BiometricOperation = 'login' | 'supervisor_override';

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  hasPin: boolean;
  biometricCount: number;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
  sessionVersion?: number;
}

export interface AuthActor {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  isActive?: boolean;
  sessionVersion?: number;
}

export interface UserBiometric {
  id: string;
  userId: string;
  credentialId: string;
  label: string;
  createdAt: string;
  lastUsedAt: string | null;
  allowedOperations?: BiometricOperation[];
}

export interface RegisterBiometricOptions {
  allowedOperations?: BiometricOperation[];
  stepUp?: {
    password?: string;
    pin?: string;
  };
}

export interface AuditLogEntry {
  id: string;
  actorUserId: string | null;
  actorUsername: string | null;
  actorRole: UserRole | null;
  authorizerUserId: string | null;
  authorizerUsername: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  metadataJson: string | null;
  createdAt: string;
}

export interface RecordAuditLogInput {
  actorUserId?: string | null;
  actorUsername?: string | null;
  actorRole?: UserRole | null;
  authorizerUserId?: string | null;
  authorizerUsername?: string | null;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  metadata?: Record<string, unknown> | string | null;
}

export interface AuditLogFilter {
  actorUserId?: string;
  action?: string;
  actionPrefix?: string;
  entityType?: string;
  entityId?: string;
  fromIso?: string;
  toIso?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface AuditLogPage {
  items: AuditLogEntry[];
  total: number;
}

export interface EnableAuthInput {
  username: string;
  displayName: string;
  password: string;
  pin?: string;
}

export interface EnableAuthResult {
  owner: AuthUser;
  recoveryCode: string;
}

export interface UpdateAuthSettingsInput {
  autoLockMinutes?: number;
}

export interface RecoverOwnerPasswordResult {
  owner: AuthUser;
  recoveryCode: string;
}

export interface VerifySupervisorOverrideInput {
  username?: string;
  userId?: string;
  password?: string;
  pin?: string;
  credentialId?: string;
  requiredPermission: Permission;
}

export interface ListUsersOptions {
  includeInactive?: boolean;
}

export interface CreateUserInput {
  username: string;
  displayName: string;
  role: UserRole;
  password: string;
  pin?: string;
}

export interface UpdateUserInput {
  displayName?: string;
  role?: UserRole;
  isActive?: boolean;
  password?: string;
  pin?: string | null;
}

export class PermissionDeniedError extends Error {
  readonly code = 'PERMISSION_DENIED' as const;
  readonly requiredPermission?: Permission;
  readonly actorRole?: UserRole | null;

  constructor(
    message: string,
    requiredPermission?: Permission,
    actorRole?: UserRole | null,
  ) {
    super(message);
    this.name = 'PermissionDeniedError';
    this.requiredPermission = requiredPermission;
    this.actorRole = actorRole;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export interface AuthService {
  getAuthConfig(): Promise<AuthConfig>;
  enableAuth(input: EnableAuthInput): Promise<EnableAuthResult>;
  disableAuth(actor: AuthActor, password: string): Promise<AuthConfig>;
  updateAuthSettings(actor: AuthActor, input: UpdateAuthSettingsInput): Promise<AuthConfig>;

  loginWithPassword(username: string, password: string): Promise<AuthUser>;
  loginWithPin(userId: string, pin: string): Promise<AuthUser>;
  loginWithBiometric(credentialId: string): Promise<AuthUser>;
  recoverOwnerPassword(
    username: string,
    recoveryCode: string,
    newPassword: string,
  ): Promise<RecoverOwnerPasswordResult>;
  verifySupervisorOverride(input: VerifySupervisorOverrideInput): Promise<AuthUser>;
  verifyActorSession?(actor: AuthActor): Promise<AuthUser | null>;

  listUsers(options?: ListUsersOptions, actor?: AuthActor): Promise<AuthUser[]>;
  createUser(actor: AuthActor, input: CreateUserInput): Promise<AuthUser>;
  updateUser(actor: AuthActor, userId: string, input: UpdateUserInput): Promise<AuthUser>;

  registerBiometric(
    actor: AuthActor,
    userId: string,
    credentialId: string,
    label: string,
    options?: RegisterBiometricOptions,
  ): Promise<UserBiometric>;
  listBiometrics(userId: string, actor?: AuthActor): Promise<UserBiometric[]>;
  removeBiometric(actor: AuthActor, biometricId: string): Promise<void>;

  getRolePermissions(actor?: AuthActor): Promise<RolePermissionsMap>;
  updateRolePermissions(
    actor: AuthActor,
    role: UserRole,
    permissions: Permission[],
  ): Promise<RolePermissionsMap>;
  hasPermission(role: UserRole, permission: Permission): Promise<boolean>;

  recordAuditLog(entry: RecordAuditLogInput, actor?: AuthActor): Promise<AuditLogEntry>;
  listAuditLogs(filter?: AuditLogFilter, actor?: AuthActor): Promise<AuditLogPage>;
  exportAuditLogsCsv(filter?: AuditLogFilter, actor?: AuthActor): Promise<string>;
}

export interface GuardedMercadinService extends MercadinService {
  voidSaleWithOverride(
    saleId: string,
    reason: string,
    authorizer: AuthUser,
  ): Promise<SaleWithDetails>;
}
