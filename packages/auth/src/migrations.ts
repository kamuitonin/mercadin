import type { DbAdapter } from '@mercadin/core';
import { DEFAULT_ROLE_PERMISSIONS, type UserRole } from './types.js';

export interface AuthMigration {
  version: number;
  name: string;
  sql: string;
}

export const AUTH_MIGRATIONS: AuthMigration[] = [
  {
    version: 1,
    name: 'initial_auth_rbac_audit_schema',
    sql: `
CREATE TABLE IF NOT EXISTS auth_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  auto_lock_minutes INTEGER NOT NULL DEFAULT 0 CHECK (auto_lock_minutes >= 0),
  recovery_code_hash TEXT,
  recovery_code_salt TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'staff')),
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  pin_hash TEXT,
  pin_salt TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  last_login_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON users (lower(username));
CREATE INDEX IF NOT EXISTS idx_users_role ON users (role);

CREATE TABLE IF NOT EXISTS role_permissions (
  role TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'staff')),
  permission TEXT NOT NULL,
  PRIMARY KEY (role, permission)
);

CREATE TABLE IF NOT EXISTS user_biometrics (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  credential_id TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_user_biometrics_user ON user_biometrics (user_id);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT,
  actor_username TEXT,
  actor_role TEXT CHECK (actor_role IS NULL OR actor_role IN ('owner', 'manager', 'staff')),
  authorizer_user_id TEXT,
  authorizer_username TEXT,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs (action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs (actor_user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs (entity_type, entity_id);
`,
  },
  {
    version: 2,
    name: 'auth_security_hardening',
    sql: `
ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE user_biometrics ADD COLUMN allowed_operations TEXT NOT NULL DEFAULT '["login","supervisor_override"]';

CREATE TABLE IF NOT EXISTS auth_rate_limits (
  scope TEXT NOT NULL,
  target_key TEXT NOT NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  window_started_at TEXT NOT NULL,
  locked_until TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (scope, target_key)
);
`,
  },
];

/**
 * Runs @mercadin/auth migrations using an isolated auth_schema_migrations table
 * so @mercadin/core's schema_migrations stays completely untouched.
 */
export async function runAuthMigrations(db: DbAdapter): Promise<void> {
  await db.init();
  await db.exec(`
    CREATE TABLE IF NOT EXISTS auth_schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const rows = await db.query<{ version: number }>('SELECT version FROM auth_schema_migrations');
  const applied = new Set(rows.map((r) => r.version));

  for (const migration of AUTH_MIGRATIONS) {
    if (applied.has(migration.version)) {
      continue;
    }
    await db.transaction(async (tx) => {
      await tx.exec(migration.sql);

      if (migration.version === 1) {
        const now = new Date().toISOString();
        await tx.execute(
          `INSERT OR IGNORE INTO auth_config (id, enabled, auto_lock_minutes, recovery_code_hash, recovery_code_salt, updated_at)
           VALUES (1, 0, 0, NULL, NULL, ?)`,
          [now],
        );

        for (const role of Object.keys(DEFAULT_ROLE_PERMISSIONS) as UserRole[]) {
          for (const permission of DEFAULT_ROLE_PERMISSIONS[role]) {
            await tx.execute(
              'INSERT OR IGNORE INTO role_permissions (role, permission) VALUES (?, ?)',
              [role, permission],
            );
          }
        }
      }

      await tx.execute(
        'INSERT INTO auth_schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
        [migration.version, migration.name, new Date().toISOString()],
      );
    });
  }
}
