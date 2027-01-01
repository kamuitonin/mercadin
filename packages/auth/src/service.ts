import { generateUuidV7, type DbAdapter, type DbTransaction, type SqlValue } from '@mercadin/core';
import {
  generateRecoveryCode,
  hashSecret,
  needsRehash,
  normalizeRecoveryCode,
  sha256Hex,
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
  type BiometricOperation,
  type CreateUserInput,
  type EnableAuthInput,
  type EnableAuthResult,
  type ListUsersOptions,
  type Permission,
  type RecordAuditLogInput,
  type RecoverOwnerPasswordResult,
  type RegisterBiometricOptions,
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
  session_version?: number;
  biometric_count?: number;
}

interface BiometricRow {
  id: string;
  user_id: string;
  credential_id: string;
  label: string;
  created_at: string;
  last_used_at: string | null;
  allowed_operations?: string;
}

interface RateLimitRow {
  scope: string;
  target_key: string;
  failed_attempts: number;
  window_started_at: string;
  locked_until: string | null;
  updated_at: string;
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
const VALID_BIOMETRIC_OPERATIONS: ReadonlySet<BiometricOperation> = new Set<BiometricOperation>([
  'login',
  'supervisor_override',
]);
const DEFAULT_BIOMETRIC_OPERATIONS: readonly BiometricOperation[] = [
  'login',
  'supervisor_override',
];
const PERMISSION_ORDER = new Map<Permission, number>(
  ALL_PERMISSIONS.map((p, idx) => [p.key, idx]),
);
const PIN_REGEX = /^\d{4,6}$/;
const AUDIT_ACTION_REGEX = /^[a-z][a-z0-9_.-]{1,63}$/;
const MIN_PASSWORD_LENGTH = 6;
const DEFAULT_AUDIT_LIMIT = 50;
const MAX_AUDIT_LIMIT = 500;
const MAX_AUDIT_EXPORT_LIMIT = 5000;
const MAX_AUDIT_STRING_LEN = 128;
const MAX_AUDIT_ENTITY_TYPE_LEN = 64;
const MAX_AUDIT_METADATA_BYTES = 16_384;
const MAX_AUTO_LOCK_MINUTES = 1440;
const MAX_FAILED_ATTEMPTS = 5;
const RATE_LIMIT_WINDOW_MS = 15 * 60_000;
const LOCKOUT_DURATION_MS = 15 * 60_000;
const RATE_LIMIT_ERROR_MESSAGE = 'Too many failed attempts. Please try again later.';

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
    sessionVersion: Number(row.session_version ?? 1),
  };
}

function parseAllowedOperations(raw: string | undefined | null): BiometricOperation[] {
  if (!raw) return [...DEFAULT_BIOMETRIC_OPERATIONS];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_BIOMETRIC_OPERATIONS];
    const ops = parsed.filter((op): op is BiometricOperation =>
      typeof op === 'string' && VALID_BIOMETRIC_OPERATIONS.has(op as BiometricOperation),
    );
    return ops.length > 0 ? Array.from(new Set(ops)) : [...DEFAULT_BIOMETRIC_OPERATIONS];
  } catch {
    return [...DEFAULT_BIOMETRIC_OPERATIONS];
  }
}

function validateAllowedOperations(
  ops: BiometricOperation[] | undefined,
): BiometricOperation[] {
  if (ops === undefined) return [...DEFAULT_BIOMETRIC_OPERATIONS];
  if (!Array.isArray(ops) || ops.length === 0) {
    throw new Error('At least one biometric operation must be specified');
  }
  const deduped: BiometricOperation[] = [];
  for (const op of ops) {
    if (!VALID_BIOMETRIC_OPERATIONS.has(op)) {
      throw new Error(`Invalid biometric operation: ${String(op)}`);
    }
    if (!deduped.includes(op)) {
      deduped.push(op);
    }
  }
  return deduped;
}

function mapBiometric(row: BiometricRow): UserBiometric {
  return {
    id: row.id,
    userId: row.user_id,
    credentialId: row.credential_id,
    label: row.label,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at ?? null,
    allowedOperations: parseAllowedOperations(row.allowed_operations),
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

function validateAuditLogInput(entry: RecordAuditLogInput): string | null {
  if (typeof entry.action !== 'string' || !AUDIT_ACTION_REGEX.test(entry.action)) {
    throw new Error('Invalid audit log action');
  }
  if (
    entry.actorRole !== undefined &&
    entry.actorRole !== null &&
    !VALID_ROLES.has(entry.actorRole)
  ) {
    throw new Error(`Invalid audit log actorRole: ${String(entry.actorRole)}`);
  }
  if (entry.actorUsername && entry.actorUsername.length > MAX_AUDIT_STRING_LEN) {
    throw new Error('Audit log actorUsername exceeds maximum length');
  }
  if (entry.authorizerUsername && entry.authorizerUsername.length > MAX_AUDIT_STRING_LEN) {
    throw new Error('Audit log authorizerUsername exceeds maximum length');
  }
  if (entry.entityType && entry.entityType.length > MAX_AUDIT_ENTITY_TYPE_LEN) {
    throw new Error('Audit log entityType exceeds maximum length');
  }
  if (entry.entityId && entry.entityId.length > MAX_AUDIT_STRING_LEN) {
    throw new Error('Audit log entityId exceeds maximum length');
  }
  const metadataJson = serializeMetadata(entry.metadata);
  if (metadataJson !== null) {
    const byteLen = new TextEncoder().encode(metadataJson).byteLength;
    if (byteLen > MAX_AUDIT_METADATA_BYTES) {
      throw new Error('Audit log metadata exceeds maximum size');
    }
  }
  return metadataJson;
}

async function insertAuditLog(
  tx: DbTransaction,
  entry: RecordAuditLogInput,
): Promise<AuditLogEntry> {
  const metadataJson = validateAuditLogInput(entry);
  const id = generateUuidV7();
  const createdAt = new Date().toISOString();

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
  async function assertNotRateLimited(
    tx: DbTransaction,
    scope: string,
    targetKey: string,
  ): Promise<void> {
    const row = await tx.queryOne<RateLimitRow>(
      'SELECT * FROM auth_rate_limits WHERE scope = ? AND target_key = ?',
      [scope, targetKey],
    );
    if (!row || !row.locked_until) return;
    const lockedUntilMs = Date.parse(row.locked_until);
    if (Number.isFinite(lockedUntilMs) && lockedUntilMs > Date.now()) {
      throw new Error(RATE_LIMIT_ERROR_MESSAGE);
    }
  }

  async function recordFailedAttempt(
    tx: DbTransaction,
    scope: string,
    targetKey: string,
  ): Promise<boolean> {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const row = await tx.queryOne<RateLimitRow>(
      'SELECT * FROM auth_rate_limits WHERE scope = ? AND target_key = ?',
      [scope, targetKey],
    );

    let failedAttempts = 1;
    let windowStartedAt = nowIso;
    if (row) {
      const windowStartMs = Date.parse(row.window_started_at);
      const lockedUntilMs = row.locked_until ? Date.parse(row.locked_until) : NaN;
      const lockExpired = Number.isFinite(lockedUntilMs) && lockedUntilMs <= nowMs;
      if (
        !lockExpired &&
        Number.isFinite(windowStartMs) &&
        nowMs - windowStartMs < RATE_LIMIT_WINDOW_MS
      ) {
        failedAttempts = row.failed_attempts + 1;
        windowStartedAt = row.window_started_at;
      }
    }

    const locked = failedAttempts >= MAX_FAILED_ATTEMPTS;
    const lockedUntil = locked ? new Date(nowMs + LOCKOUT_DURATION_MS).toISOString() : null;

    await tx.execute(
      `INSERT INTO auth_rate_limits (scope, target_key, failed_attempts, window_started_at, locked_until, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(scope, target_key) DO UPDATE SET
         failed_attempts = excluded.failed_attempts,
         window_started_at = excluded.window_started_at,
         locked_until = excluded.locked_until,
         updated_at = excluded.updated_at`,
      [scope, targetKey, failedAttempts, windowStartedAt, lockedUntil, nowIso],
    );

    return locked;
  }

  async function clearRateLimit(
    tx: DbTransaction,
    scope: string,
    targetKey: string,
  ): Promise<void> {
    await tx.execute('DELETE FROM auth_rate_limits WHERE scope = ? AND target_key = ?', [
      scope,
      targetKey,
    ]);
  }

  async function resolveLiveActor(
    tx: DbTransaction,
    actor: AuthActor,
  ): Promise<UserRow | null> {
    if (!actor || !actor.id || actor.isActive === false || !VALID_ROLES.has(actor.role)) {
      return null;
    }
    const row = await loadUserRowById(tx, actor.id);
    if (!row || row.is_active !== 1) {
      return null;
    }
    if (
      actor.sessionVersion !== undefined &&
      Number(row.session_version ?? 1) !== actor.sessionVersion
    ) {
      return null;
    }
    return row;
  }

  async function requireActorPermission(
    tx: DbTransaction,
    actor: AuthActor,
    permission: Permission,
  ): Promise<UserRow> {
    if (!actor || !VALID_ROLES.has(actor.role)) {
      throw new PermissionDeniedError('Authentication required', permission, null);
    }
    const liveRow = await resolveLiveActor(tx, actor);
    if (!liveRow) {
      throw new PermissionDeniedError(
        'Session invalid or inactive',
        permission,
        actor.role,
      );
    }
    const allowed = await checkHasPermission(tx, liveRow.role, permission);
    if (!allowed) {
      throw new PermissionDeniedError(
        `Permission denied: ${permission}`,
        permission,
        liveRow.role,
      );
    }
    return liveRow;
  }

  return {
    async getAuthConfig(): Promise<AuthConfig> {
      return readAuthConfig(db);
    },

    async verifyActorSession(actor: AuthActor): Promise<AuthUser | null> {
      const liveRow = await resolveLiveActor(db, actor);
      return liveRow ? mapAuthUser(liveRow) : null;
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
        const rateKey = username.toLowerCase();
        await assertNotRateLimited(db, 'enable_auth', rateKey);

        const existingOwner = await loadUserRowByUsername(db, username);
        if (!existingOwner || existingOwner.role !== 'owner' || existingOwner.is_active !== 1) {
          await recordFailedAttempt(db, 'enable_auth', rateKey);
          throw new Error('Invalid owner credentials');
        }
        const ok = await verifySecret(
          input.password,
          existingOwner.password_hash,
          existingOwner.password_salt,
        );
        if (!ok) {
          const locked = await recordFailedAttempt(db, 'enable_auth', rateKey);
          await insertAuditLog(db, {
            actorUserId: existingOwner.id,
            actorUsername: existingOwner.username,
            actorRole: existingOwner.role,
            action: 'auth.enable_failed',
            entityType: 'auth_config',
            entityId: '1',
            metadata: { reason: 'invalid_password', ...(locked ? { rateLimited: true } : {}) },
          });
          throw new Error(locked ? RATE_LIMIT_ERROR_MESSAGE : 'Invalid owner credentials');
        }

        const recoveryCode = generateRecoveryCode();
        const recoveryHashed = await hashSecret(normalizeRecoveryCode(recoveryCode));
        const now = new Date().toISOString();

        const owner = await db.transaction(async (tx) => {
          await clearRateLimit(tx, 'enable_auth', rateKey);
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

      const ownerRow = await resolveLiveActor(db, actor);
      if (!ownerRow || ownerRow.role !== 'owner' || ownerRow.is_active !== 1) {
        throw new PermissionDeniedError(
          'Active owner account required',
          'admin.settings',
          actor.role,
        );
      }

      await assertNotRateLimited(db, 'disable_auth', ownerRow.id);

      const ok = await verifySecret(password, ownerRow.password_hash, ownerRow.password_salt);
      if (!ok) {
        const locked = await recordFailedAttempt(db, 'disable_auth', ownerRow.id);
        await insertAuditLog(db, {
          actorUserId: ownerRow.id,
          actorUsername: ownerRow.username,
          actorRole: ownerRow.role,
          action: 'auth.disable_failed',
          entityType: 'auth_config',
          entityId: '1',
          metadata: { reason: 'invalid_password', ...(locked ? { rateLimited: true } : {}) },
        });
        throw new Error(locked ? RATE_LIMIT_ERROR_MESSAGE : 'Invalid password');
      }

      const now = new Date().toISOString();
      return db.transaction(async (tx) => {
        await clearRateLimit(tx, 'disable_auth', ownerRow.id);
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
      const liveOwner = await resolveLiveActor(db, actor);
      if (!liveOwner || liveOwner.role !== 'owner') {
        throw new PermissionDeniedError(
          'Active owner account required',
          'admin.settings',
          actor.role,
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
      const rateKey = trimmedUsername.toLowerCase();
      await assertNotRateLimited(db, 'login_password', rateKey);

      const row = await loadUserRowByUsername(db, trimmedUsername);

      if (!row || row.is_active !== 1) {
        const locked = await recordFailedAttempt(db, 'login_password', rateKey);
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
            ...(locked ? { rateLimited: true } : {}),
          },
        });
        throw new Error(locked ? RATE_LIMIT_ERROR_MESSAGE : 'Invalid username or password');
      }

      const ok = await verifySecret(password, row.password_hash, row.password_salt);
      if (!ok) {
        const locked = await recordFailedAttempt(db, 'login_password', rateKey);
        await insertAuditLog(db, {
          actorUserId: row.id,
          actorUsername: row.username,
          actorRole: row.role,
          action: 'auth.login_failed',
          entityType: 'user',
          entityId: row.id,
          metadata: {
            method: 'password',
            reason: 'invalid_password',
            ...(locked ? { rateLimited: true } : {}),
          },
        });
        throw new Error(locked ? RATE_LIMIT_ERROR_MESSAGE : 'Invalid username or password');
      }

      const upgraded = needsRehash(row.password_hash) ? await hashSecret(password) : null;
      const now = new Date().toISOString();
      return db.transaction(async (tx) => {
        const res = upgraded
          ? await tx.execute(
              'UPDATE users SET last_login_at = ?, updated_at = ?, password_hash = ?, password_salt = ? WHERE id = ? AND is_active = 1',
              [now, now, upgraded.hash, upgraded.salt, row.id],
            )
          : await tx.execute(
              'UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ? AND is_active = 1',
              [now, now, row.id],
            );
        if (res.changes !== 1) {
          throw new Error('Invalid username or password');
        }
        await clearRateLimit(tx, 'login_password', rateKey);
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
      await assertNotRateLimited(db, 'login_pin', userId);

      const row = await loadUserRowById(db, userId);

      if (!row || row.is_active !== 1 || !row.pin_hash || !row.pin_salt) {
        const locked = await recordFailedAttempt(db, 'login_pin', userId);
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
            ...(locked ? { rateLimited: true } : {}),
          },
        });
        throw new Error(locked ? RATE_LIMIT_ERROR_MESSAGE : 'Invalid PIN');
      }

      const ok = await verifySecret(validPin, row.pin_hash, row.pin_salt);
      if (!ok) {
        const locked = await recordFailedAttempt(db, 'login_pin', userId);
        await insertAuditLog(db, {
          actorUserId: row.id,
          actorUsername: row.username,
          actorRole: row.role,
          action: 'auth.login_failed',
          entityType: 'user',
          entityId: row.id,
          metadata: {
            method: 'pin',
            reason: 'invalid_pin',
            ...(locked ? { rateLimited: true } : {}),
          },
        });
        throw new Error(locked ? RATE_LIMIT_ERROR_MESSAGE : 'Invalid PIN');
      }

      const upgraded = needsRehash(row.pin_hash) ? await hashSecret(validPin) : null;
      const now = new Date().toISOString();
      return db.transaction(async (tx) => {
        const res = upgraded
          ? await tx.execute(
              'UPDATE users SET last_login_at = ?, updated_at = ?, pin_hash = ?, pin_salt = ? WHERE id = ? AND is_active = 1',
              [now, now, upgraded.hash, upgraded.salt, row.id],
            )
          : await tx.execute(
              'UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ? AND is_active = 1',
              [now, now, row.id],
            );
        if (res.changes !== 1) {
          throw new Error('Invalid PIN');
        }
        await clearRateLimit(tx, 'login_pin', userId);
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

      const credRateKey = await sha256Hex(trimmedId);
      await assertNotRateLimited(db, 'login_biometric', credRateKey);

      const bio = await db.queryOne<BiometricRow>(
        'SELECT * FROM user_biometrics WHERE credential_id = ?',
        [trimmedId],
      );
      if (!bio) {
        await assertNotRateLimited(db, 'login_biometric', 'unknown');
        const locked = await recordFailedAttempt(db, 'login_biometric', 'unknown');
        await recordFailedAttempt(db, 'login_biometric', credRateKey);
        await insertAuditLog(db, {
          action: 'auth.login_failed',
          entityType: 'user_biometric',
          metadata: {
            method: 'biometric',
            reason: 'credential_not_found',
            ...(locked ? { rateLimited: true } : {}),
          },
        });
        throw new Error(locked ? RATE_LIMIT_ERROR_MESSAGE : 'Biometric credential not recognized');
      }

      const allowedOps = parseAllowedOperations(bio.allowed_operations);
      if (!allowedOps.includes('login')) {
        await recordFailedAttempt(db, 'login_biometric', credRateKey);
        await insertAuditLog(db, {
          actorUserId: bio.user_id,
          action: 'auth.login_failed',
          entityType: 'user_biometric',
          entityId: bio.id,
          metadata: { method: 'biometric', reason: 'operation_not_allowed' },
        });
        throw new Error('Biometric credential is not authorized for login');
      }

      const now = new Date().toISOString();
      return db.transaction(async (tx) => {
        const bioUpdate = await tx.execute(
          'UPDATE user_biometrics SET last_used_at = ? WHERE id = ? AND credential_id = ?',
          [now, bio.id, trimmedId],
        );
        if (bioUpdate.changes !== 1) {
          throw new Error('Biometric credential not recognized');
        }

        const userUpdate = await tx.execute(
          'UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ? AND is_active = 1',
          [now, now, bio.user_id],
        );
        if (userUpdate.changes !== 1) {
          throw new Error('User account is inactive');
        }

        await clearRateLimit(tx, 'login_biometric', credRateKey);
        const row = await loadUserRowById(tx, bio.user_id);
        if (!row) {
          throw new Error('User account is inactive');
        }

        await insertAuditLog(tx, {
          actorUserId: row.id,
          actorUsername: row.username,
          actorRole: row.role,
          action: 'auth.login_biometric',
          entityType: 'user',
          entityId: row.id,
          metadata: { method: 'biometric', biometricId: bio.id, label: bio.label },
        });
        return mapAuthUser(row);
      });
    },

    async recoverOwnerPassword(
      username: string,
      recoveryCode: string,
      newPassword: string,
    ): Promise<RecoverOwnerPasswordResult> {
      validatePassword(newPassword);
      const trimmedUsername = username.trim();
      const rateKey = trimmedUsername.toLowerCase();
      await assertNotRateLimited(db, 'owner_recovery', rateKey);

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
        const locked = await recordFailedAttempt(db, 'owner_recovery', rateKey);
        await insertAuditLog(db, {
          actorUserId: ownerRow?.id ?? null,
          actorUsername: ownerRow?.username ?? trimmedUsername,
          actorRole: ownerRow?.role ?? null,
          action: 'auth.owner_recovery_failed',
          entityType: 'user',
          entityId: ownerRow?.id ?? null,
          metadata: {
            reason: 'invalid_owner_or_code',
            ...(locked ? { rateLimited: true } : {}),
          },
        });
        throw new Error(locked ? RATE_LIMIT_ERROR_MESSAGE : 'Invalid owner username or recovery code');
      }

      const ok = await verifySecret(
        normalizedCode,
        cfg.recovery_code_hash,
        cfg.recovery_code_salt,
      );
      if (!ok) {
        const locked = await recordFailedAttempt(db, 'owner_recovery', rateKey);
        await insertAuditLog(db, {
          actorUserId: ownerRow.id,
          actorUsername: ownerRow.username,
          actorRole: ownerRow.role,
          action: 'auth.owner_recovery_failed',
          entityType: 'user',
          entityId: ownerRow.id,
          metadata: {
            reason: 'invalid_recovery_code',
            ...(locked ? { rateLimited: true } : {}),
          },
        });
        throw new Error(locked ? RATE_LIMIT_ERROR_MESSAGE : 'Invalid owner username or recovery code');
      }

      const newPasswordHashed = await hashSecret(newPassword);
      const nextRecoveryCode = generateRecoveryCode();
      const nextRecoveryHashed = await hashSecret(normalizeRecoveryCode(nextRecoveryCode));
      const now = new Date().toISOString();

      const owner = await db.transaction(async (tx) => {
        const res = await tx.execute(
          `UPDATE users
           SET password_hash = ?, password_salt = ?, session_version = session_version + 1, updated_at = ?
           WHERE id = ? AND role = 'owner' AND is_active = 1`,
          [newPasswordHashed.hash, newPasswordHashed.salt, now, ownerRow.id],
        );
        if (res.changes !== 1) {
          throw new Error('Invalid owner username or recovery code');
        }
        await tx.execute(
          `UPDATE auth_config
           SET recovery_code_hash = ?, recovery_code_salt = ?, updated_at = ?
           WHERE id = 1`,
          [nextRecoveryHashed.hash, nextRecoveryHashed.salt, now],
        );
        await clearRateLimit(tx, 'owner_recovery', rateKey);
        await insertAuditLog(tx, {
          actorUserId: ownerRow.id,
          actorUsername: ownerRow.username,
          actorRole: ownerRow.role,
          action: 'auth.owner_recovered',
          entityType: 'user',
          entityId: ownerRow.id,
          metadata: { recoveryCodeRotated: true, sessionsInvalidated: true },
        });
        const refreshed = await loadUserRowById(tx, ownerRow.id);
        return mapAuthUser(refreshed ?? ownerRow);
      });

      return { owner, recoveryCode: nextRecoveryCode };
    },

    async verifySupervisorOverride(input: VerifySupervisorOverrideInput): Promise<AuthUser> {
      if (input.credentialId !== undefined && input.credentialId.trim().length > 0) {
        const trimmedCredId = input.credentialId.trim();
        const credRateKey = await sha256Hex(trimmedCredId);
        await assertNotRateLimited(db, 'supervisor_override', credRateKey);

        const result = await db.transaction(async (tx) => {
          const bio = await tx.queryOne<BiometricRow>(
            'SELECT * FROM user_biometrics WHERE credential_id = ?',
            [trimmedCredId],
          );
          if (!bio) {
            await assertNotRateLimited(tx, 'supervisor_override', 'unknown');
            const locked = await recordFailedAttempt(tx, 'supervisor_override', 'unknown');
            await recordFailedAttempt(tx, 'supervisor_override', credRateKey);
            return {
              ok: false as const,
              error: new Error(locked ? RATE_LIMIT_ERROR_MESSAGE : 'Biometric credential not recognized'),
            };
          }

          const allowedOps = parseAllowedOperations(bio.allowed_operations);
          if (!allowedOps.includes('supervisor_override')) {
            await recordFailedAttempt(tx, 'supervisor_override', credRateKey);
            return {
              ok: false as const,
              error: new PermissionDeniedError(
                'Biometric credential is not authorized for supervisor overrides',
                input.requiredPermission,
                null,
              ),
            };
          }

          const userRow = await loadUserRowById(tx, bio.user_id);
          if (!userRow || userRow.is_active !== 1) {
            await recordFailedAttempt(tx, 'supervisor_override', credRateKey);
            return { ok: false as const, error: new Error('Authorizer account is inactive') };
          }

          const allowed = await checkHasPermission(tx, userRow.role, input.requiredPermission);
          if (!allowed) {
            return {
              ok: false as const,
              error: new PermissionDeniedError(
                `Supervisor lacks required permission: ${input.requiredPermission}`,
                input.requiredPermission,
                userRow.role,
              ),
            };
          }

          const bioUpdate = await tx.execute(
            'UPDATE user_biometrics SET last_used_at = ? WHERE id = ? AND credential_id = ?',
            [new Date().toISOString(), bio.id, trimmedCredId],
          );
          if (bioUpdate.changes !== 1) {
            return { ok: false as const, error: new Error('Biometric credential not recognized') };
          }

          await clearRateLimit(tx, 'supervisor_override', credRateKey);
          return { ok: true as const, user: mapAuthUser(userRow) };
        });

        if (!result.ok) {
          throw result.error;
        }
        return result.user;
      }

      let rateKey: string;
      let userRow: UserRow | null = null;
      if (input.userId) {
        rateKey = `id:${input.userId}`;
        await assertNotRateLimited(db, 'supervisor_override', rateKey);
        userRow = await loadUserRowById(db, input.userId);
      } else if (input.username) {
        rateKey = `user:${input.username.trim().toLowerCase()}`;
        await assertNotRateLimited(db, 'supervisor_override', rateKey);
        userRow = await loadUserRowByUsername(db, input.username);
      } else {
        throw new Error('Authorizer userId, username, or credentialId is required');
      }

      if (!userRow || userRow.is_active !== 1) {
        const locked = await recordFailedAttempt(db, 'supervisor_override', rateKey);
        throw new Error(locked ? RATE_LIMIT_ERROR_MESSAGE : 'Invalid supervisor credentials');
      }

      let verifiedMethod: 'pin' | 'password';
      let verifiedHash: string;
      if (input.pin !== undefined && input.pin !== '') {
        const validPin = validatePin(input.pin);
        if (!userRow.pin_hash || !userRow.pin_salt) {
          const locked = await recordFailedAttempt(db, 'supervisor_override', rateKey);
          throw new Error(locked ? RATE_LIMIT_ERROR_MESSAGE : 'Supervisor PIN is not configured');
        }
        const ok = await verifySecret(validPin, userRow.pin_hash, userRow.pin_salt);
        if (!ok) {
          const locked = await recordFailedAttempt(db, 'supervisor_override', rateKey);
          throw new Error(locked ? RATE_LIMIT_ERROR_MESSAGE : 'Invalid supervisor credentials');
        }
        verifiedMethod = 'pin';
        verifiedHash = userRow.pin_hash;
      } else if (input.password !== undefined && input.password !== '') {
        const ok = await verifySecret(
          input.password,
          userRow.password_hash,
          userRow.password_salt,
        );
        if (!ok) {
          const locked = await recordFailedAttempt(db, 'supervisor_override', rateKey);
          throw new Error(locked ? RATE_LIMIT_ERROR_MESSAGE : 'Invalid supervisor credentials');
        }
        verifiedMethod = 'password';
        verifiedHash = userRow.password_hash;
      } else {
        throw new Error('Password, PIN, or biometric credentialId is required');
      }

      const txResult = await db.transaction(async (tx) => {
        const freshRow = await loadUserRowById(tx, userRow.id);
        if (!freshRow || freshRow.is_active !== 1) {
          return { ok: false as const, error: new Error('Invalid supervisor credentials') };
        }
        const currentHash =
          verifiedMethod === 'pin' ? freshRow.pin_hash : freshRow.password_hash;
        if (currentHash !== verifiedHash) {
          return { ok: false as const, error: new Error('Invalid supervisor credentials') };
        }
        const allowed = await checkHasPermission(tx, freshRow.role, input.requiredPermission);
        if (!allowed) {
          return {
            ok: false as const,
            error: new PermissionDeniedError(
              `Supervisor lacks required permission: ${input.requiredPermission}`,
              input.requiredPermission,
              freshRow.role,
            ),
          };
        }
        await clearRateLimit(tx, 'supervisor_override', rateKey);
        return { ok: true as const, user: mapAuthUser(freshRow) };
      });

      if (!txResult.ok) {
        throw txResult.error;
      }
      return txResult.user;
    },

    async listUsers(options?: ListUsersOptions, actor?: AuthActor): Promise<AuthUser[]> {
      const includeInactive = options?.includeInactive ?? false;
      if (actor !== undefined) {
        if (includeInactive) {
          await requireActorPermission(db, actor, 'admin.users');
        } else {
          const live = await resolveLiveActor(db, actor);
          if (!live) {
            throw new PermissionDeniedError('Authentication required', 'admin.users', actor?.role ?? null);
          }
        }
      }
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

      const bumpSessionVersion =
        input.password !== undefined ||
        nextRole !== target.role ||
        (target.is_active === 1 && !nextIsActive);

      const now = new Date().toISOString();

      return db.transaction(async (tx) => {
        await tx.execute(
          `UPDATE users
           SET display_name = ?, role = ?, is_active = ?,
               password_hash = ?, password_salt = ?,
               pin_hash = ?, pin_salt = ?,
               session_version = session_version + ?,
               updated_at = ?
           WHERE id = ?`,
          [
            nextDisplayName,
            nextRole,
            nextIsActive ? 1 : 0,
            nextPasswordHash,
            nextPasswordSalt,
            nextPinHash,
            nextPinSalt,
            bumpSessionVersion ? 1 : 0,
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
      options?: RegisterBiometricOptions,
    ): Promise<UserBiometric> {
      const trimmedCredentialId = credentialId.trim();
      const trimmedLabel = label.trim();
      if (!trimmedCredentialId) {
        throw new Error('Biometric credentialId is required');
      }
      if (!trimmedLabel) {
        throw new Error('Biometric label is required');
      }

      const allowedOperations = validateAllowedOperations(options?.allowedOperations);

      if (!actor) {
        throw new PermissionDeniedError('Authentication required', 'admin.users', null);
      }

      const liveActor =
        actor.id !== userId
          ? await requireActorPermission(db, actor, 'admin.users')
          : await resolveLiveActor(db, actor);
      if (!liveActor) {
        throw new PermissionDeniedError('Session invalid or inactive', 'admin.users', actor.role);
      }

      if (options?.stepUp) {
        await assertNotRateLimited(db, 'biometric_step_up', liveActor.id);
        let stepUpOk = false;
        if (options.stepUp.password !== undefined && options.stepUp.password !== '') {
          stepUpOk = await verifySecret(
            options.stepUp.password,
            liveActor.password_hash,
            liveActor.password_salt,
          );
        } else if (options.stepUp.pin !== undefined && options.stepUp.pin !== '') {
          const validPin = validatePin(options.stepUp.pin);
          if (!liveActor.pin_hash || !liveActor.pin_salt) {
            throw new Error('PIN is not configured for step-up verification');
          }
          stepUpOk = await verifySecret(validPin, liveActor.pin_hash, liveActor.pin_salt);
        } else {
          throw new Error('Step-up password or PIN is required');
        }
        if (!stepUpOk) {
          const locked = await recordFailedAttempt(db, 'biometric_step_up', liveActor.id);
          throw new Error(locked ? RATE_LIMIT_ERROR_MESSAGE : 'Step-up verification failed');
        }
        await clearRateLimit(db, 'biometric_step_up', liveActor.id);
      }

      const target = await loadUserRowById(db, userId);
      if (!target || target.is_active !== 1) {
        throw new Error('Active target user not found');
      }

      const id = generateUuidV7();
      const now = new Date().toISOString();
      const allowedOperationsJson = JSON.stringify(allowedOperations);

      return db.transaction(async (tx) => {
        await tx.execute(
          `INSERT INTO user_biometrics (id, user_id, credential_id, label, allowed_operations, created_at, last_used_at)
           VALUES (?, ?, ?, ?, ?, ?, NULL)`,
          [id, userId, trimmedCredentialId, trimmedLabel, allowedOperationsJson, now],
        );

        await insertAuditLog(tx, {
          actorUserId: liveActor.id,
          actorUsername: liveActor.username,
          actorRole: liveActor.role,
          action: 'user.biometric_added',
          entityType: 'user_biometric',
          entityId: id,
          metadata: {
            userId,
            targetUsername: target.username,
            label: trimmedLabel,
            allowedOperations,
            stepUpVerified: Boolean(options?.stepUp),
          },
        });

        return {
          id,
          userId,
          credentialId: trimmedCredentialId,
          label: trimmedLabel,
          createdAt: now,
          lastUsedAt: null,
          allowedOperations,
        };
      });
    },

    async listBiometrics(userId: string, actor?: AuthActor): Promise<UserBiometric[]> {
      if (actor !== undefined) {
        if (actor.id !== userId) {
          await requireActorPermission(db, actor, 'admin.users');
        } else {
          const live = await resolveLiveActor(db, actor);
          if (!live) {
            throw new PermissionDeniedError('Authentication required', 'admin.users', actor.role);
          }
        }
      }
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
      const liveActor =
        actor.id !== row.user_id
          ? await requireActorPermission(db, actor, 'admin.users')
          : await resolveLiveActor(db, actor);
      if (!liveActor) {
        throw new PermissionDeniedError('Session invalid or inactive', 'admin.users', actor.role);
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

    async getRolePermissions(actor?: AuthActor): Promise<RolePermissionsMap> {
      if (actor !== undefined) {
        const live = await resolveLiveActor(db, actor);
        if (!live) {
          throw new PermissionDeniedError('Authentication required', 'admin.permissions', actor?.role ?? null);
        }
      }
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

    async recordAuditLog(entry: RecordAuditLogInput, actor?: AuthActor): Promise<AuditLogEntry> {
      if (actor !== undefined) {
        const liveActor = await resolveLiveActor(db, actor);
        if (!liveActor) {
          throw new PermissionDeniedError('Session invalid or inactive', 'audit.view', actor?.role ?? null);
        }
        if (
          (entry.actorUserId !== undefined &&
            entry.actorUserId !== null &&
            entry.actorUserId !== liveActor.id) ||
          (entry.actorUsername !== undefined &&
            entry.actorUsername !== null &&
            entry.actorUsername !== liveActor.username) ||
          (entry.actorRole !== undefined &&
            entry.actorRole !== null &&
            entry.actorRole !== liveActor.role)
        ) {
          throw new PermissionDeniedError(
            'Audit log actor fields cannot differ from the authenticated actor',
            'audit.view',
            liveActor.role,
          );
        }
        return insertAuditLog(db, {
          ...entry,
          actorUserId: liveActor.id,
          actorUsername: liveActor.username,
          actorRole: liveActor.role,
        });
      }
      return insertAuditLog(db, entry);
    },

    async listAuditLogs(filter: AuditLogFilter = {}, actor?: AuthActor): Promise<AuditLogPage> {
      if (actor !== undefined) {
        await requireActorPermission(db, actor, 'audit.view');
      }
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

    async exportAuditLogsCsv(filter: AuditLogFilter = {}, actor?: AuthActor): Promise<string> {
      if (actor !== undefined) {
        await requireActorPermission(db, actor, 'audit.export');
      }
      const { whereClause, params } = buildAuditFilterQuery(filter);
      const rawLimit = filter.limit ?? MAX_AUDIT_EXPORT_LIMIT;
      const limit = Math.max(1, Math.min(Math.floor(rawLimit), MAX_AUDIT_EXPORT_LIMIT));
      const offset = Math.max(0, Math.floor(filter.offset ?? 0));
      const queryParams = [...params, limit, offset];

      const rows = await db.query<AuditLogRow>(
        `SELECT * FROM audit_logs
         ${whereClause}
         ORDER BY created_at DESC, id DESC
         LIMIT ? OFFSET ?`,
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
