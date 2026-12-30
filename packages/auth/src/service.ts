import { generateUuidV7, type DbAdapter, type DbTransaction, type SqlValue } from '@mercadin/core';
import {
  generateRecoveryCode,
  hashSecret,
  normalizeRecoveryCode,
  verifySecret,
} from './crypto.js';
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  OWNER_LOCKED_PERMISSIONS,
  PermissionDeniedError,
  VALID_PERMISSION_SET,
  type AuditLogEntry,
  type AuditLogFilter,
  type AuditLogPage,
  type AuthActor,
  type AuthConfig,
  type AuthService,
  type AuthUser,
  type CreateUserInput,
  type EnableAuthInput,
  type EnableAuthResult,
  type ListUsersOptions,
  type Permission,
  type RecordAuditLogInput,
  type RecoverOwnerPasswordResult,
  type RolePermissionsMap,
  type UpdateAuthSettingsInput,
  type UpdateUserInput,
  type UserBiometric,
  type UserRole,
  type VerifySupervisorOverrideInput,
} from './types.js';

interface AuthConfigRow {
  id: number;
  enabled: number;
  auto_lock_minutes: number;
  recovery_code_hash: string | null;
  recovery_code_salt: string | null;
  updated_at: string;
}

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  role: UserRole;
  password_hash: string;
  password_salt: string;
  pin_hash: string | null;
  pin_salt: string | null;
  is_active: number;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
  biometric_count?: number;
}

interface BiometricRow {
  id: string;
  user_id: string;
  credential_id: string;
  label: string;
  created_at: string;
  last_used_at: string | null;
}

interface AuditLogRow {
  id: string;
  actor_user_id: string | null;
  actor_username: string | null;
  actor_role: UserRole | null;
  authorizer_user_id: string | null;
  authorizer_username: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  metadata_json: string | null;
  created_at: string;
}

const VALID_ROLES: ReadonlySet<UserRole> = new Set<UserRole>(['owner', 'manager', 'staff']);
const PERMISSION_ORDER = new Map<Permission, number>(
  ALL_PERMISSIONS.map((p, idx) => [p.key, idx]),
);
const PIN_REGEX = /^\d{4,6}$/;
const MIN_PASSWORD_LENGTH = 6;
const DEFAULT_AUDIT_LIMIT = 50;
const MAX_AUDIT_LIMIT = 500;
const MAX_AUTO_LOCK_MINUTES = 1440;

const AUDIT_CSV_HEADERS = [
  'id',
  'created_at',
  'action',
  'actor_user_id',
  'actor_username',
  'actor_role',
  'authorizer_user_id',
  'authorizer_username',
  'entity_type',
  'entity_id',
  'metadata_json',
] as const;

function mapAuthUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    isActive: row.is_active === 1,
    hasPin: Boolean(row.pin_hash && row.pin_salt),
    biometricCount: Number(row.biometric_count ?? 0),
    lastLoginAt: row.last_login_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapBiometric(row: BiometricRow): UserBiometric {
  return {
    id: row.id,
    userId: row.user_id,
    credentialId: row.credential_id,
    label: row.label,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at ?? null,
  };
}

function mapAuditLog(row: AuditLogRow): AuditLogEntry {
  return {
    id: row.id,
    actorUserId: row.actor_user_id ?? null,
    actorUsername: row.actor_username ?? null,
    actorRole: row.actor_role ?? null,
    authorizerUserId: row.authorizer_user_id ?? null,
    authorizerUsername: row.authorizer_username ?? null,
    action: row.action,
    entityType: row.entity_type ?? null,
    entityId: row.entity_id ?? null,
    metadataJson: row.metadata_json ?? null,
    createdAt: row.created_at,
  };
}

function serializeMetadata(metadata: Record<string, unknown> | string | null | undefined): string | null {
  if (metadata === null || metadata === undefined) return null;
  if (typeof metadata === 'string') return metadata;
  return JSON.stringify(metadata);
}

function validateUsername(username: string): string {
  const trimmed = username.trim();
  if (!trimmed || trimmed.length < 2) {
    throw new Error('Username must be at least 2 characters');
  }
  if (trimmed.length > 64) {
    throw new Error('Username must be at most 64 characters');
  }
  if (/\s/.test(trimmed)) {
    throw new Error('Username cannot contain whitespace');
  }
  return trimmed;
}

function validateDisplayName(displayName: string): string {
  const trimmed = displayName.trim();
  if (!trimmed) {
    throw new Error('Display name is required');
  }
  return trimmed;
}

function validatePassword(password: string): void {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
}

function validatePin(pin: string): string {
  const trimmed = pin.trim();
  if (!PIN_REGEX.test(trimmed)) {
    throw new Error('PIN must be 4 to 6 numeric digits');
  }
  return trimmed;
}

function validateRole(role: string): UserRole {
  if (!VALID_ROLES.has(role as UserRole)) {
    throw new Error(`Invalid role: ${role}`);
  }
  return role as UserRole;
}

function sortPermissions(perms: Iterable<Permission>): Permission[] {
  return Array.from(new Set(perms)).sort(
    (a, b) => (PERMISSION_ORDER.get(a) ?? 999) - (PERMISSION_ORDER.get(b) ?? 999),
  );
}

function escapeCsvCell(value: string | null | undefined): string {
  let str = value ?? '';
  if (/^[=+\-@\t\r]/.test(str) && !/^[+-]\d+(?:[.,]\d+)?$/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes('"') || str.includes(',') || str.includes('\r') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

async function insertAuditLog(
  tx: DbTransaction,
  entry: RecordAuditLogInput,
): Promise<AuditLogEntry> {
  const id = generateUuidV7();
  const createdAt = new Date().toISOString();
  const metadataJson = serializeMetadata(entry.metadata);

  await tx.execute(
    `INSERT INTO audit_logs (
       id, actor_user_id, actor_username, actor_role,
       authorizer_user_id, authorizer_username,
       action, entity_type, entity_id, metadata_json, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      entry.actorUserId ?? null,
      entry.actorUsername ?? null,
      entry.actorRole ?? null,
      entry.authorizerUserId ?? null,
      entry.authorizerUsername ?? null,
      entry.action,
      entry.entityType ?? null,
      entry.entityId ?? null,
      metadataJson,
      createdAt,
    ],
  );

  return {
    id,
    actorUserId: entry.actorUserId ?? null,
    actorUsername: entry.actorUsername ?? null,
    actorRole: entry.actorRole ?? null,
    authorizerUserId: entry.authorizerUserId ?? null,
    authorizerUsername: entry.authorizerUsername ?? null,
    action: entry.action,
    entityType: entry.entityType ?? null,
    entityId: entry.entityId ?? null,
    metadataJson,
    createdAt,
  };
}

async function seedDefaultPermissionsIfMissing(tx: DbTransaction): Promise<void> {
  const countRow = await tx.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM role_permissions');
  if ((countRow?.cnt ?? 0) > 0) {
    return;
  }
  for (const role of Object.keys(DEFAULT_ROLE_PERMISSIONS) as UserRole[]) {
    for (const permission of DEFAULT_ROLE_PERMISSIONS[role]) {
      await tx.execute(
        'INSERT OR IGNORE INTO role_permissions (role, permission) VALUES (?, ?)',
        [role, permission],
      );
    }
  }
}

async function loadUserRowById(tx: DbTransaction, userId: string): Promise<UserRow | null> {
  return tx.queryOne<UserRow>(
    `SELECT u.*,
            (SELECT COUNT(*) FROM user_biometrics ub WHERE ub.user_id = u.id) AS biometric_count
     FROM users u
     WHERE u.id = ?`,
    [userId],
  );
}

async function loadUserRowByUsername(tx: DbTransaction, username: string): Promise<UserRow | null> {
  return tx.queryOne<UserRow>(
    `SELECT u.*,
            (SELECT COUNT(*) FROM user_biometrics ub WHERE ub.user_id = u.id) AS biometric_count
     FROM users u
     WHERE lower(u.username) = lower(?)`,
    [username.trim()],
  );
}

async function checkHasPermission(
  tx: DbTransaction,
  role: UserRole,
  permission: Permission,
): Promise<boolean> {
  if (role === 'owner' && OWNER_LOCKED_PERMISSIONS.includes(permission)) {
    return true;
  }
  const row = await tx.queryOne<{ permission: string }>(
    'SELECT permission FROM role_permissions WHERE role = ? AND permission = ?',
    [role, permission],
  );
  return row !== null;
}

async function readAuthConfig(tx: DbTransaction): Promise<AuthConfig> {
  const cfg = await tx.queryOne<AuthConfigRow>('SELECT * FROM auth_config WHERE id = 1');
  const ownerRow = await tx.queryOne<{ cnt: number }>(
    "SELECT COUNT(*) AS cnt FROM users WHERE role = 'owner' AND is_active = 1",
  );
  return {
    enabled: cfg ? cfg.enabled === 1 : false,
    autoLockMinutes: cfg ? cfg.auto_lock_minutes : 0,
    hasOwner: (ownerRow?.cnt ?? 0) > 0,
  };
}

function buildAuditFilterQuery(filter: AuditLogFilter = {}): {
  whereClause: string;
  params: SqlValue[];
} {
  const conditions: string[] = [];
  const params: SqlValue[] = [];

  if (filter.actorUserId) {
    conditions.push('actor_user_id = ?');
    params.push(filter.actorUserId);
  }
  if (filter.action) {
    conditions.push('action = ?');
    params.push(filter.action);
  }
  if (filter.actionPrefix) {
    conditions.push('action LIKE ?');
    params.push(`${filter.actionPrefix}%`);
  }
  if (filter.entityType) {
    conditions.push('entity_type = ?');
    params.push(filter.entityType);
  }
  if (filter.entityId) {
    conditions.push('entity_id = ?');
    params.push(filter.entityId);
  }
  if (filter.fromIso) {
    conditions.push('created_at >= ?');
    params.push(filter.fromIso);
  }
  if (filter.toIso) {
    conditions.push('created_at <= ?');
    params.push(filter.toIso);
  }
  if (filter.search && filter.search.trim().length > 0) {
    const pattern = `%${filter.search.trim().toLowerCase()}%`;
    conditions.push(
      `(lower(action) LIKE ? OR lower(COALESCE(actor_username, '')) LIKE ? OR lower(COALESCE(authorizer_username, '')) LIKE ? OR lower(COALESCE(entity_id, '')) LIKE ? OR lower(COALESCE(metadata_json, '')) LIKE ?)`,
    );
    params.push(pattern, pattern, pattern, pattern, pattern);
  }

  return {
    whereClause: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
    params,
  };
}

export function createAuthService(db: DbAdapter): AuthService {
  async function requireActorPermission(
    tx: DbTransaction,
    actor: AuthActor,
    permission: Permission,
  ): Promise<void> {
    if (!actor || !VALID_ROLES.has(actor.role)) {
      throw new PermissionDeniedError('Authentication required', permission, null);
    }
    const allowed = await checkHasPermission(tx, actor.role, permission);
    if (!allowed) {
      throw new PermissionDeniedError(
        `Permission denied: ${permission}`,
        permission,
        actor.role,
      );
    }
  }

  return {
    async getAuthConfig(): Promise<AuthConfig> {
      return readAuthConfig(db);
    },

    async enableAuth(input: EnableAuthInput): Promise<EnableAuthResult> {
      const username = validateUsername(input.username);
      const displayName = input.displayName ? input.displayName.trim() : '';
      if (typeof input.password !== 'string' || input.password.length === 0) {
        throw new Error('Password is required');
      }

      const existingOwnerCount = await db.queryOne<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM users WHERE role = 'owner' AND is_active = 1",
      );

      if ((existingOwnerCount?.cnt ?? 0) > 0) {
        const existingOwner = await loadUserRowByUsername(db, username);
        if (!existingOwner || existingOwner.role !== 'owner' || existingOwner.is_active !== 1) {
          throw new Error('Invalid owner credentials');
        }
        const ok = await verifySecret(
          input.password,
          existingOwner.password_hash,
          existingOwner.password_salt,
        );
        if (!ok) {
          await insertAuditLog(db, {
            actorUserId: existingOwner.id,
            actorUsername: existingOwner.username,
            actorRole: existingOwner.role,
            action: 'auth.enable_failed',
            entityType: 'auth_config',
            entityId: '1',
            metadata: { reason: 'invalid_password' },
          });
          throw new Error('Invalid owner credentials');
        }

        const recoveryCode = generateRecoveryCode();
        const recoveryHashed = await hashSecret(normalizeRecoveryCode(recoveryCode));
        const now = new Date().toISOString();

        const owner = await db.transaction(async (tx) => {
          await seedDefaultPermissionsIfMissing(tx);
          await tx.execute(
            `INSERT INTO auth_config (id, enabled, auto_lock_minutes, recovery_code_hash, recovery_code_salt, updated_at)
             VALUES (1, 1, 0, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               enabled = 1,
               recovery_code_hash = excluded.recovery_code_hash,
               recovery_code_salt = excluded.recovery_code_salt,
               updated_at = excluded.updated_at`,
            [recoveryHashed.hash, recoveryHashed.salt, now],
          );

          await insertAuditLog(tx, {
            actorUserId: existingOwner.id,
            actorUsername: existingOwner.username,
            actorRole: existingOwner.role,
            action: 'auth.enabled',
            entityType: 'auth_config',
            entityId: '1',
            metadata: { reenabled: true },
          });

          const refreshed = await loadUserRowById(tx, existingOwner.id);
          return mapAuthUser(refreshed ?? existingOwner);
        });

        return { owner, recoveryCode };
      }

      const validDisplayName = validateDisplayName(displayName);
      validatePassword(input.password);
      const validPin = input.pin !== undefined && input.pin !== '' ? validatePin(input.pin) : null;

      const passwordHashed = await hashSecret(input.password);
      const pinHashed = validPin ? await hashSecret(validPin) : null;
      const recoveryCode = generateRecoveryCode();
      const recoveryHashed = await hashSecret(normalizeRecoveryCode(recoveryCode));

      const ownerId = generateUuidV7();
      const now = new Date().toISOString();

      const owner = await db.transaction(async (tx) => {
        await tx.execute(
          `INSERT INTO users (
             id, username, display_name, role,
             password_hash, password_salt, pin_hash, pin_salt,
             is_active, last_login_at, created_at, updated_at
           ) VALUES (?, ?, ?, 'owner', ?, ?, ?, ?, 1, ?, ?, ?)`,
          [
            ownerId,
            username,
            validDisplayName,
            passwordHashed.hash,
            passwordHashed.salt,
            pinHashed?.hash ?? null,
            pinHashed?.salt ?? null,
            now,
            now,
            now,
          ],
        );

        await seedDefaultPermissionsIfMissing(tx);

        await tx.execute(
          `INSERT INTO auth_config (id, enabled, auto_lock_minutes, recovery_code_hash, recovery_code_salt, updated_at)
           VALUES (1, 1, 0, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             enabled = 1,
             recovery_code_hash = excluded.recovery_code_hash,
             recovery_code_salt = excluded.recovery_code_salt,
             updated_at = excluded.updated_at`,
          [recoveryHashed.hash, recoveryHashed.salt, now],
        );

        await insertAuditLog(tx, {
          actorUserId: ownerId,
          actorUsername: username,
          actorRole: 'owner',
          action: 'auth.enabled',
          entityType: 'auth_config',
          entityId: '1',
          metadata: { reenabled: false, hasPin: Boolean(pinHashed) },
        });

        const row = await loadUserRowById(tx, ownerId);
        return mapAuthUser(row!);
      });

      return { owner, recoveryCode };
    },

    async disableAuth(actor: AuthActor, password: string): Promise<AuthConfig> {
      if (!actor || actor.role !== 'owner') {
        throw new PermissionDeniedError(
          'Only an owner can disable authentication',
          'admin.settings',
          actor?.role ?? null,
        );
      }

      const ownerRow = await loadUserRowById(db, actor.id);
      if (!ownerRow || ownerRow.role !== 'owner' || ownerRow.is_active !== 1) {
        throw new PermissionDeniedError(
          'Active owner account required',
          'admin.settings',
          actor.role,
        );
      }

      const ok = await verifySecret(password, ownerRow.password_hash, ownerRow.password_salt);
      if (!ok) {
        await insertAuditLog(db, {
          actorUserId: ownerRow.id,
          actorUsername: ownerRow.username,
          actorRole: ownerRow.role,
          action: 'auth.disable_failed',
          entityType: 'auth_config',
          entityId: '1',
          metadata: { reason: 'invalid_password' },
        });
        throw new Error('Invalid password');
      }

      const now = new Date().toISOString();
      return db.transaction(async (tx) => {
        await tx.execute(
          `INSERT INTO auth_config (id, enabled, auto_lock_minutes, recovery_code_hash, recovery_code_salt, updated_at)
           VALUES (1, 0, 0, NULL, NULL, ?)
           ON CONFLICT(id) DO UPDATE SET enabled = 0, updated_at = excluded.updated_at`,
          [now],
        );

        await insertAuditLog(tx, {
          actorUserId: ownerRow.id,
          actorUsername: ownerRow.username,
          actorRole: ownerRow.role,
          action: 'auth.disabled',
          entityType: 'auth_config',
          entityId: '1',
        });

        return readAuthConfig(tx);
      });
    },

    async updateAuthSettings(
      actor: AuthActor,
      input: UpdateAuthSettingsInput,
    ): Promise<AuthConfig> {
      if (!actor || actor.role !== 'owner') {
        throw new PermissionDeniedError(
          'Only an owner can update authentication settings',
          'admin.settings',
          actor?.role ?? null,
        );
      }

      return db.transaction(async (tx) => {
        const current = await readAuthConfig(tx);
        let autoLockMinutes = current.autoLockMinutes;
        if (input.autoLockMinutes !== undefined) {
          if (
            !Number.isInteger(input.autoLockMinutes) ||
            input.autoLockMinutes < 0 ||
            input.autoLockMinutes > MAX_AUTO_LOCK_MINUTES
          ) {
            throw new Error(
              `autoLockMinutes must be an integer between 0 and ${MAX_AUTO_LOCK_MINUTES}`,
            );
          }
          autoLockMinutes = input.autoLockMinutes;
        }

        const now = new Date().toISOString();
        await tx.execute(
          `INSERT INTO auth_config (id, enabled, auto_lock_minutes, recovery_code_hash, recovery_code_salt, updated_at)
           VALUES (1, ?, ?, NULL, NULL, ?)
           ON CONFLICT(id) DO UPDATE SET
             auto_lock_minutes = excluded.auto_lock_minutes,
             updated_at = excluded.updated_at`,
          [current.enabled ? 1 : 0, autoLockMinutes, now],
        );

        await insertAuditLog(tx, {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'auth.settings_updated',
          entityType: 'auth_config',
          entityId: '1',
          metadata: { autoLockMinutes },
        });

        return readAuthConfig(tx);
      });
    },

    async loginWithPassword(username: string, password: string): Promise<AuthUser> {
      const trimmedUsername = username.trim();
      const row = await loadUserRowByUsername(db, trimmedUsername);

      if (!row || row.is_active !== 1) {
        await insertAuditLog(db, {
          actorUserId: row?.id ?? null,
          actorUsername: row?.username ?? trimmedUsername,
          actorRole: row?.role ?? null,
          action: 'auth.login_failed',
          entityType: 'user',
          entityId: row?.id ?? null,
          metadata: {
            method: 'password',
            reason: !row ? 'user_not_found' : 'inactive_user',
          },
        });
        throw new Error('Invalid username or password');
      }

      const ok = await verifySecret(password, row.password_hash, row.password_salt);
      if (!ok) {
        await insertAuditLog(db, {
          actorUserId: row.id,
          actorUsername: row.username,
          actorRole: row.role,
          action: 'auth.login_failed',
          entityType: 'user',
          entityId: row.id,
          metadata: { method: 'password', reason: 'invalid_password' },
        });
        throw new Error('Invalid username or password');
      }

      const now = new Date().toISOString();
      return db.transaction(async (tx) => {
        await tx.execute('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?', [
          now,
          now,
          row.id,
        ]);
        await insertAuditLog(tx, {
          actorUserId: row.id,
          actorUsername: row.username,
          actorRole: row.role,
          action: 'auth.login',
          entityType: 'user',
          entityId: row.id,
          metadata: { method: 'password' },
        });
        const updated = await loadUserRowById(tx, row.id);
        return mapAuthUser(updated ?? { ...row, last_login_at: now, updated_at: now });
      });
    },

    async loginWithPin(userId: string, pin: string): Promise<AuthUser> {
      const validPin = validatePin(pin);
      const row = await loadUserRowById(db, userId);

      if (!row || row.is_active !== 1 || !row.pin_hash || !row.pin_salt) {
        await insertAuditLog(db, {
          actorUserId: row?.id ?? null,
          actorUsername: row?.username ?? null,
          actorRole: row?.role ?? null,
          action: 'auth.login_failed',
          entityType: 'user',
          entityId: row?.id ?? userId,
          metadata: {
            method: 'pin',
            reason: !row
              ? 'user_not_found'
              : row.is_active !== 1
                ? 'inactive_user'
                : 'pin_not_configured',
          },
        });
        throw new Error('Invalid PIN');
      }

      const ok = await verifySecret(validPin, row.pin_hash, row.pin_salt);
      if (!ok) {
        await insertAuditLog(db, {
          actorUserId: row.id,
          actorUsername: row.username,
          actorRole: row.role,
          action: 'auth.login_failed',
          entityType: 'user',
          entityId: row.id,
          metadata: { method: 'pin', reason: 'invalid_pin' },
        });
        throw new Error('Invalid PIN');
      }

      const now = new Date().toISOString();
      return db.transaction(async (tx) => {
        await tx.execute('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?', [
          now,
          now,
          row.id,
        ]);
        await insertAuditLog(tx, {
          actorUserId: row.id,
          actorUsername: row.username,
          actorRole: row.role,
          action: 'auth.login_pin',
          entityType: 'user',
          entityId: row.id,
          metadata: { method: 'pin' },
        });
        const updated = await loadUserRowById(tx, row.id);
        return mapAuthUser(updated ?? { ...row, last_login_at: now, updated_at: now });
      });
    },

    async loginWithBiometric(credentialId: string): Promise<AuthUser> {
      const trimmedId = credentialId.trim();
      if (!trimmedId) {
        throw new Error('Biometric credentialId is required');
      }

      const bio = await db.queryOne<BiometricRow>(
        'SELECT * FROM user_biometrics WHERE credential_id = ?',
        [trimmedId],
      );
      if (!bio) {
        await insertAuditLog(db, {
          action: 'auth.login_failed',
          entityType: 'user_biometric',
          metadata: { method: 'biometric', reason: 'credential_not_found' },
        });
        throw new Error('Biometric credential not recognized');
      }

      const row = await loadUserRowById(db, bio.user_id);
      if (!row || row.is_active !== 1) {
        await insertAuditLog(db, {
          actorUserId: row?.id ?? bio.user_id,
          actorUsername: row?.username ?? null,
          actorRole: row?.role ?? null,
          action: 'auth.login_failed',
          entityType: 'user',
          entityId: bio.user_id,
          metadata: { method: 'biometric', reason: 'inactive_user' },
        });
        throw new Error('User account is inactive');
      }

      const now = new Date().toISOString();
      return db.transaction(async (tx) => {
        await tx.execute('UPDATE user_biometrics SET last_used_at = ? WHERE id = ?', [
          now,
          bio.id,
        ]);
        await tx.execute('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?', [
          now,
          now,
          row.id,
        ]);
        await insertAuditLog(tx, {
          actorUserId: row.id,
          actorUsername: row.username,
          actorRole: row.role,
          action: 'auth.login_biometric',
          entityType: 'user',
          entityId: row.id,
          metadata: { method: 'biometric', biometricId: bio.id, label: bio.label },
        });
        const updated = await loadUserRowById(tx, row.id);
        return mapAuthUser(updated ?? { ...row, last_login_at: now, updated_at: now });
      });
    },

    async recoverOwnerPassword(
      username: string,
      recoveryCode: string,
      newPassword: string,
    ): Promise<RecoverOwnerPasswordResult> {
      validatePassword(newPassword);
      const trimmedUsername = username.trim();
      const normalizedCode = normalizeRecoveryCode(recoveryCode);
      if (!normalizedCode) {
        throw new Error('Recovery code is required');
      }

      const ownerRow = await loadUserRowByUsername(db, trimmedUsername);
      const cfg = await db.queryOne<AuthConfigRow>('SELECT * FROM auth_config WHERE id = 1');

      if (
        !ownerRow ||
        ownerRow.role !== 'owner' ||
        ownerRow.is_active !== 1 ||
        !cfg?.recovery_code_hash ||
        !cfg?.recovery_code_salt
      ) {
        await insertAuditLog(db, {
          actorUserId: ownerRow?.id ?? null,
          actorUsername: ownerRow?.username ?? trimmedUsername,
          actorRole: ownerRow?.role ?? null,
          action: 'auth.owner_recovery_failed',
          entityType: 'user',
          entityId: ownerRow?.id ?? null,
          metadata: { reason: 'invalid_owner_or_code' },
        });
        throw new Error('Invalid owner username or recovery code');
      }

      const ok = await verifySecret(
        normalizedCode,
        cfg.recovery_code_hash,
        cfg.recovery_code_salt,
      );
      if (!ok) {
        await insertAuditLog(db, {
          actorUserId: ownerRow.id,
          actorUsername: ownerRow.username,
          actorRole: ownerRow.role,
          action: 'auth.owner_recovery_failed',
          entityType: 'user',
          entityId: ownerRow.id,
          metadata: { reason: 'invalid_recovery_code' },
        });
        throw new Error('Invalid owner username or recovery code');
      }

      const newPasswordHashed = await hashSecret(newPassword);
      const nextRecoveryCode = generateRecoveryCode();
      const nextRecoveryHashed = await hashSecret(normalizeRecoveryCode(nextRecoveryCode));
      const now = new Date().toISOString();

      const owner = await db.transaction(async (tx) => {
        await tx.execute(
          'UPDATE users SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?',
          [newPasswordHashed.hash, newPasswordHashed.salt, now, ownerRow.id],
        );
        await tx.execute(
          `UPDATE auth_config
           SET recovery_code_hash = ?, recovery_code_salt = ?, updated_at = ?
           WHERE id = 1`,
          [nextRecoveryHashed.hash, nextRecoveryHashed.salt, now],
        );
        await insertAuditLog(tx, {
          actorUserId: ownerRow.id,
          actorUsername: ownerRow.username,
          actorRole: ownerRow.role,
          action: 'auth.owner_recovered',
          entityType: 'user',
          entityId: ownerRow.id,
          metadata: { recoveryCodeRotated: true },
        });
        const refreshed = await loadUserRowById(tx, ownerRow.id);
        return mapAuthUser(refreshed ?? ownerRow);
      });

      return { owner, recoveryCode: nextRecoveryCode };
    },

    async verifySupervisorOverride(input: VerifySupervisorOverrideInput): Promise<AuthUser> {
      let userRow: UserRow | null = null;

      if (input.credentialId !== undefined && input.credentialId.trim().length > 0) {
        const bio = await db.queryOne<BiometricRow>(
          'SELECT * FROM user_biometrics WHERE credential_id = ?',
          [input.credentialId.trim()],
        );
        if (!bio) {
          throw new Error('Biometric credential not recognized');
        }
        userRow = await loadUserRowById(db, bio.user_id);
        if (!userRow || userRow.is_active !== 1) {
          throw new Error('Authorizer account is inactive');
        }
        await db.execute('UPDATE user_biometrics SET last_used_at = ? WHERE id = ?', [
          new Date().toISOString(),
          bio.id,
        ]);
      } else {
        if (input.userId) {
          userRow = await loadUserRowById(db, input.userId);
        } else if (input.username) {
          userRow = await loadUserRowByUsername(db, input.username);
        } else {
          throw new Error('Authorizer userId, username, or credentialId is required');
        }

        if (!userRow || userRow.is_active !== 1) {
          throw new Error('Invalid supervisor credentials');
        }

        if (input.pin !== undefined && input.pin !== '') {
          const validPin = validatePin(input.pin);
          if (!userRow.pin_hash || !userRow.pin_salt) {
            throw new Error('Supervisor PIN is not configured');
          }
          const ok = await verifySecret(validPin, userRow.pin_hash, userRow.pin_salt);
          if (!ok) {
            throw new Error('Invalid supervisor credentials');
          }
        } else if (input.password !== undefined && input.password !== '') {
          const ok = await verifySecret(
            input.password,
            userRow.password_hash,
            userRow.password_salt,
          );
          if (!ok) {
            throw new Error('Invalid supervisor credentials');
          }
        } else {
          throw new Error('Password, PIN, or biometric credentialId is required');
        }
      }

      const allowed = await checkHasPermission(db, userRow.role, input.requiredPermission);
      if (!allowed) {
        throw new PermissionDeniedError(
          `Supervisor lacks required permission: ${input.requiredPermission}`,
          input.requiredPermission,
          userRow.role,
        );
      }

      return mapAuthUser(userRow);
    },

    async listUsers(options?: ListUsersOptions): Promise<AuthUser[]> {
      const includeInactive = options?.includeInactive ?? false;
      const where = includeInactive ? '' : 'WHERE u.is_active = 1';
      const rows = await db.query<UserRow>(
        `SELECT u.*,
                (SELECT COUNT(*) FROM user_biometrics ub WHERE ub.user_id = u.id) AS biometric_count
         FROM users u
         ${where}
         ORDER BY
           CASE u.role WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END,
           lower(u.display_name) ASC`,
      );
      return rows.map(mapAuthUser);
    },

    async createUser(actor: AuthActor, input: CreateUserInput): Promise<AuthUser> {
      const username = validateUsername(input.username);
      const displayName = validateDisplayName(input.displayName);
      const role = validateRole(input.role);
      validatePassword(input.password);
      const validPin = input.pin !== undefined && input.pin !== '' ? validatePin(input.pin) : null;

      await requireActorPermission(db, actor, 'admin.users');

      if (role === 'owner' && actor.role !== 'owner') {
        throw new PermissionDeniedError(
          'Only an owner can create another owner account',
          'admin.users',
          actor.role,
        );
      }

      const existing = await loadUserRowByUsername(db, username);
      if (existing) {
        throw new Error(`Username "${username}" is already in use`);
      }

      const passwordHashed = await hashSecret(input.password);
      const pinHashed = validPin ? await hashSecret(validPin) : null;
      const userId = generateUuidV7();
      const now = new Date().toISOString();

      return db.transaction(async (tx) => {
        await tx.execute(
          `INSERT INTO users (
             id, username, display_name, role,
             password_hash, password_salt, pin_hash, pin_salt,
             is_active, last_login_at, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)`,
          [
            userId,
            username,
            displayName,
            role,
            passwordHashed.hash,
            passwordHashed.salt,
            pinHashed?.hash ?? null,
            pinHashed?.salt ?? null,
            now,
            now,
          ],
        );

        await insertAuditLog(tx, {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'user.created',
          entityType: 'user',
          entityId: userId,
          metadata: { username, displayName, role, hasPin: Boolean(pinHashed) },
        });

        const row = await loadUserRowById(tx, userId);
        return mapAuthUser(row!);
      });
    },

    async updateUser(
      actor: AuthActor,
      userId: string,
      input: UpdateUserInput,
    ): Promise<AuthUser> {
      await requireActorPermission(db, actor, 'admin.users');

      const target = await loadUserRowById(db, userId);
      if (!target) {
        throw new Error(`User not found: ${userId}`);
      }

      if ((target.role === 'owner' || input.role === 'owner') && actor.role !== 'owner') {
        throw new PermissionDeniedError(
          'Only an owner can modify or assign the owner role',
          'admin.users',
          actor.role,
        );
      }

      const nextDisplayName =
        input.displayName !== undefined
          ? validateDisplayName(input.displayName)
          : target.display_name;
      const nextRole = input.role !== undefined ? validateRole(input.role) : target.role;
      const nextIsActive =
        input.isActive !== undefined ? input.isActive : target.is_active === 1;

      const isLosingActiveOwner =
        target.role === 'owner' &&
        target.is_active === 1 &&
        (nextRole !== 'owner' || !nextIsActive);

      if (isLosingActiveOwner) {
        const ownerCountRow = await db.queryOne<{ cnt: number }>(
          "SELECT COUNT(*) AS cnt FROM users WHERE role = 'owner' AND is_active = 1",
        );
        if ((ownerCountRow?.cnt ?? 0) <= 1) {
          throw new Error('Cannot deactivate or demote the last active owner');
        }
      }

      let nextPasswordHash = target.password_hash;
      let nextPasswordSalt = target.password_salt;
      if (input.password !== undefined) {
        validatePassword(input.password);
        const hashed = await hashSecret(input.password);
        nextPasswordHash = hashed.hash;
        nextPasswordSalt = hashed.salt;
      }

      let nextPinHash = target.pin_hash;
      let nextPinSalt = target.pin_salt;
      let pinChanged = false;
      if (input.pin === null) {
        nextPinHash = null;
        nextPinSalt = null;
        pinChanged = true;
      } else if (input.pin !== undefined) {
        const validPin = validatePin(input.pin);
        const hashed = await hashSecret(validPin);
        nextPinHash = hashed.hash;
        nextPinSalt = hashed.salt;
        pinChanged = true;
      }

      const changedFields: string[] = [];
      if (input.displayName !== undefined) changedFields.push('displayName');
      if (input.role !== undefined) changedFields.push('role');
      if (input.isActive !== undefined) changedFields.push('isActive');
      if (input.password !== undefined) changedFields.push('password');
      if (pinChanged) changedFields.push(input.pin === null ? 'pinCleared' : 'pin');

      const now = new Date().toISOString();

      return db.transaction(async (tx) => {
        await tx.execute(
          `UPDATE users
           SET display_name = ?, role = ?, is_active = ?,
               password_hash = ?, password_salt = ?,
               pin_hash = ?, pin_salt = ?, updated_at = ?
           WHERE id = ?`,
          [
            nextDisplayName,
            nextRole,
            nextIsActive ? 1 : 0,
            nextPasswordHash,
            nextPasswordSalt,
            nextPinHash,
            nextPinSalt,
            now,
            userId,
          ],
        );

        await insertAuditLog(tx, {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'user.updated',
          entityType: 'user',
          entityId: userId,
          metadata: {
            username: target.username,
            role: nextRole,
            isActive: nextIsActive,
            changedFields,
          },
        });

        const updated = await loadUserRowById(tx, userId);
        return mapAuthUser(updated!);
      });
    },

    async registerBiometric(
      actor: AuthActor,
      userId: string,
      credentialId: string,
      label: string,
    ): Promise<UserBiometric> {
      const trimmedCredentialId = credentialId.trim();
      const trimmedLabel = label.trim();
      if (!trimmedCredentialId) {
        throw new Error('Biometric credentialId is required');
      }
      if (!trimmedLabel) {
        throw new Error('Biometric label is required');
      }

      if (!actor) {
        throw new PermissionDeniedError('Authentication required', 'admin.users', null);
      }
      if (actor.id !== userId) {
        await requireActorPermission(db, actor, 'admin.users');
      }

      const target = await loadUserRowById(db, userId);
      if (!target || target.is_active !== 1) {
        throw new Error('Active target user not found');
      }

      const id = generateUuidV7();
      const now = new Date().toISOString();

      return db.transaction(async (tx) => {
        await tx.execute(
          `INSERT INTO user_biometrics (id, user_id, credential_id, label, created_at, last_used_at)
           VALUES (?, ?, ?, ?, ?, NULL)`,
          [id, userId, trimmedCredentialId, trimmedLabel, now],
        );

        await insertAuditLog(tx, {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'user.biometric_added',
          entityType: 'user_biometric',
          entityId: id,
          metadata: { userId, targetUsername: target.username, label: trimmedLabel },
        });

        return {
          id,
          userId,
          credentialId: trimmedCredentialId,
          label: trimmedLabel,
          createdAt: now,
          lastUsedAt: null,
        };
      });
    },

    async listBiometrics(userId: string): Promise<UserBiometric[]> {
      const rows = await db.query<BiometricRow>(
        'SELECT * FROM user_biometrics WHERE user_id = ? ORDER BY created_at ASC',
        [userId],
      );
      return rows.map(mapBiometric);
    },

    async removeBiometric(actor: AuthActor, biometricId: string): Promise<void> {
      const row = await db.queryOne<BiometricRow>(
        'SELECT * FROM user_biometrics WHERE id = ?',
        [biometricId],
      );
      if (!row) {
        throw new Error(`Biometric credential not found: ${biometricId}`);
      }

      if (!actor) {
        throw new PermissionDeniedError('Authentication required', 'admin.users', null);
      }
      if (actor.id !== row.user_id) {
        await requireActorPermission(db, actor, 'admin.users');
      }

      await db.transaction(async (tx) => {
        await tx.execute('DELETE FROM user_biometrics WHERE id = ?', [biometricId]);
        await insertAuditLog(tx, {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'user.biometric_removed',
          entityType: 'user_biometric',
          entityId: biometricId,
          metadata: { userId: row.user_id, label: row.label },
        });
      });
    },

    async getRolePermissions(): Promise<RolePermissionsMap> {
      const rows = await db.query<{ role: UserRole; permission: Permission }>(
        'SELECT role, permission FROM role_permissions',
      );
      const map: Record<UserRole, Set<Permission>> = {
        owner: new Set<Permission>(OWNER_LOCKED_PERMISSIONS),
        manager: new Set<Permission>(),
        staff: new Set<Permission>(),
      };

      for (const row of rows) {
        if (VALID_ROLES.has(row.role) && VALID_PERMISSION_SET.has(row.permission)) {
          map[row.role].add(row.permission);
        }
      }

      return {
        owner: sortPermissions(map.owner),
        manager: sortPermissions(map.manager),
        staff: sortPermissions(map.staff),
      };
    },

    async updateRolePermissions(
      actor: AuthActor,
      role: UserRole,
      permissions: Permission[],
    ): Promise<RolePermissionsMap> {
      const validRole = validateRole(role);
      await requireActorPermission(db, actor, 'admin.permissions');

      const deduped: Permission[] = [];
      const seen = new Set<Permission>();
      for (const perm of permissions) {
        if (!VALID_PERMISSION_SET.has(perm)) {
          throw new Error(`Invalid permission: ${String(perm)}`);
        }
        if (!seen.has(perm)) {
          seen.add(perm);
          deduped.push(perm);
        }
      }

      if (validRole === 'owner') {
        const missing = OWNER_LOCKED_PERMISSIONS.filter((p) => !seen.has(p));
        if (missing.length > 0) {
          throw new Error(
            `Cannot remove owner-locked permissions: ${missing.join(', ')}`,
          );
        }
      }

      const sorted = sortPermissions(deduped);

      await db.transaction(async (tx) => {
        await tx.execute('DELETE FROM role_permissions WHERE role = ?', [validRole]);
        for (const permission of sorted) {
          await tx.execute(
            'INSERT INTO role_permissions (role, permission) VALUES (?, ?)',
            [validRole, permission],
          );
        }
        await insertAuditLog(tx, {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'permissions.updated',
          entityType: 'role_permissions',
          entityId: validRole,
          metadata: { role: validRole, count: sorted.length, permissions: sorted },
        });
      });

      return this.getRolePermissions();
    },

    async hasPermission(role: UserRole, permission: Permission): Promise<boolean> {
      if (!VALID_ROLES.has(role) || !VALID_PERMISSION_SET.has(permission)) {
        return false;
      }
      return checkHasPermission(db, role, permission);
    },

    async recordAuditLog(entry: RecordAuditLogInput): Promise<AuditLogEntry> {
      return insertAuditLog(db, entry);
    },

    async listAuditLogs(filter: AuditLogFilter = {}): Promise<AuditLogPage> {
      const { whereClause, params } = buildAuditFilterQuery(filter);
      const countRow = await db.queryOne<{ total: number }>(
        `SELECT COUNT(*) AS total FROM audit_logs ${whereClause}`,
        params,
      );
      const total = countRow?.total ?? 0;

      const rawLimit = filter.limit ?? DEFAULT_AUDIT_LIMIT;
      const limit = Math.max(1, Math.min(Math.floor(rawLimit), MAX_AUDIT_LIMIT));
      const offset = Math.max(0, Math.floor(filter.offset ?? 0));

      const rows = await db.query<AuditLogRow>(
        `SELECT * FROM audit_logs
         ${whereClause}
         ORDER BY created_at DESC, id DESC
         LIMIT ? OFFSET ?`,
        [...params, limit, offset],
      );

      return { items: rows.map(mapAuditLog), total };
    },

    async exportAuditLogsCsv(filter: AuditLogFilter = {}): Promise<string> {
      const { whereClause, params } = buildAuditFilterQuery(filter);
      const queryParams = [...params];
      let paginationSql = '';

      if (filter.limit !== undefined) {
        const limit = Math.max(1, Math.floor(filter.limit));
        const offset = Math.max(0, Math.floor(filter.offset ?? 0));
        paginationSql = 'LIMIT ? OFFSET ?';
        queryParams.push(limit, offset);
      }

      const rows = await db.query<AuditLogRow>(
        `SELECT * FROM audit_logs
         ${whereClause}
         ORDER BY created_at DESC, id DESC
         ${paginationSql}`,
        queryParams,
      );

      const lines: string[] = [AUDIT_CSV_HEADERS.join(',')];
      for (const row of rows) {
        lines.push(
          [
            row.id,
            row.created_at,
            row.action,
            row.actor_user_id,
            row.actor_username,
            row.actor_role,
            row.authorizer_user_id,
            row.authorizer_username,
            row.entity_type,
            row.entity_id,
            row.metadata_json,
          ]
            .map(escapeCsvCell)
            .join(','),
        );
      }

      return `\uFEFF${lines.join('\r\n')}`;
    },
  };
}
