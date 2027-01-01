import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createMercadinService,
  runMigrations,
  type DbAdapter,
} from '@mercadin/core';
import { BetterSqlite3Adapter } from '@mercadin/core/node';
import { SqlJsAdapter } from '@mercadin/core/web';
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  OWNER_LOCKED_PERMISSIONS,
  PermissionDeniedError,
  constantTimeEqual,
  createAuthService,
  createGuardedMercadinService,
  generateRecoveryCode,
  hashSecret,
  normalizeRecoveryCode,
  runAuthMigrations,
  verifySecret,
  type AuthActor,
  type AuthService,
} from '../src/index.js';
import { isBiometryAvailable } from '../src/webauthn.js';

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

describe('crypto helpers', () => {
  it('hashes and verifies secrets with PBKDF2-SHA256 and random salts', async () => {
    const first = await hashSecret('senha-super-secreta');
    const second = await hashSecret('senha-super-secreta');

    expect(first.salt).not.toBe(second.salt);
    expect(first.hash).not.toBe(second.hash);
    expect(await verifySecret('senha-super-secreta', first.hash, first.salt)).toBe(true);
    expect(await verifySecret('outra-senha', first.hash, first.salt)).toBe(false);
    expect(await verifySecret('senha-super-secreta', first.hash, 'not-hex')).toBe(false);
  });

  it('compares strings in constant time', () => {
    expect(constantTimeEqual('abc123', 'abc123')).toBe(true);
    expect(constantTimeEqual('abc123', 'abc124')).toBe(false);
    expect(constantTimeEqual('abc', 'abcd')).toBe(false);
    expect(constantTimeEqual('', '')).toBe(true);
  });

  it('generates unambiguous recovery codes in XXXX-XXXX-XXXX-XXXX format', () => {
    for (let i = 0; i < 20; i++) {
      const code = generateRecoveryCode();
      expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
      expect(code).not.toMatch(/[0O1I]/);
      expect(normalizeRecoveryCode(`  ${code.toLowerCase()}  `)).toBe(code.replace(/-/g, ''));
    }
  });
});

describe('migrations (BetterSqlite3Adapter & SqlJsAdapter)', () => {
  const adapters: Array<{ name: string; create: () => DbAdapter }> = [
    { name: 'BetterSqlite3Adapter', create: () => new BetterSqlite3Adapter(':memory:') },
    {
      name: 'SqlJsAdapter',
      create: () => new SqlJsAdapter({ dbName: `auth-test-${Math.random().toString(36).slice(2)}` }),
    },
  ];

  for (const { name, create } of adapters) {
    it(`runs isolated auth migrations, enforces lower(username) uniqueness, and cascades biometric deletes on ${name}`, async () => {
      const db = create();
      try {
        await runMigrations(db);
        await runAuthMigrations(db);
        // Re-running is idempotent
        await runAuthMigrations(db);

        const coreMigrations = await db.query<{ version: number }>('SELECT version FROM schema_migrations');
        const authMigrations = await db.query<{ version: number }>('SELECT version FROM auth_schema_migrations');
        expect(coreMigrations.length).toBeGreaterThanOrEqual(1);
        expect(authMigrations).toHaveLength(2);

        const auth = createAuthService(db);
        const { owner } = await auth.enableAuth({
          username: 'Admin',
          displayName: 'Dono',
          password: 'password123',
        });

        // Case-insensitive unique index check at DB level
        await expect(
          db.execute(
            `INSERT INTO users (id, username, display_name, role, password_hash, password_salt, is_active, created_at, updated_at)
             VALUES ('dup-id', 'admin', 'Dup', 'staff', 'h', 's', 1, '2026-01-01', '2026-01-01')`,
          ),
        ).rejects.toThrow();

        const bio = await auth.registerBiometric(toActor(owner), owner.id, 'cred-xyz', 'Touch ID');
        expect(bio.credentialId).toBe('cred-xyz');

        // ON DELETE CASCADE removes biometrics when user row is deleted directly
        await db.execute('DELETE FROM users WHERE id = ?', [owner.id]);
        const remainingBios = await db.query('SELECT * FROM user_biometrics WHERE id = ?', [bio.id]);
        expect(remainingBios).toHaveLength(0);
      } finally {
        await db.close();
      }
    });
  }
});

describe('AuthService', () => {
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

  it('starts disabled with no owner, enables opt-in, disables, and re-enables with existing owner password', async () => {
    const initial = await auth.getAuthConfig();
    expect(initial).toEqual({ enabled: false, autoLockMinutes: 0, hasOwner: false });

    const { owner, recoveryCode } = await auth.enableAuth({
      username: 'Dono',
      displayName: 'João Dono',
      password: 'ownerPassword1',
      pin: '1234',
    });

    expect(owner.role).toBe('owner');
    expect(owner.hasPin).toBe(true);
    expect(owner.biometricCount).toBe(0);
    expect('passwordHash' in owner).toBe(false);
    expect('pinHash' in owner).toBe(false);
    expect(recoveryCode).toMatch(/^[A-HJ-NP-Z2-9]{4}-/);

    const enabledCfg = await auth.getAuthConfig();
    expect(enabledCfg).toEqual({ enabled: true, autoLockMinutes: 0, hasOwner: true });

    const updatedCfg = await auth.updateAuthSettings(toActor(owner), { autoLockMinutes: 15 });
    expect(updatedCfg.autoLockMinutes).toBe(15);

    // Disable with wrong password fails
    await expect(auth.disableAuth(toActor(owner), 'wrong-pass')).rejects.toThrow();

    // Disable with right password succeeds
    const disabledCfg = await auth.disableAuth(toActor(owner), 'ownerPassword1');
    expect(disabledCfg.enabled).toBe(false);
    expect(disabledCfg.hasOwner).toBe(true);

    // Re-enable with wrong password fails
    await expect(
      auth.enableAuth({ username: 'dono', displayName: 'João Dono', password: 'wrong' }),
    ).rejects.toThrow();

    // Re-enable with existing owner password succeeds and rotates recovery code
    const reenabled = await auth.enableAuth({
      username: 'dono',
      displayName: 'João Dono',
      password: 'ownerPassword1',
    });
    expect(reenabled.owner.id).toBe(owner.id);
    expect(reenabled.recoveryCode).not.toBe(recoveryCode);
    expect((await auth.getAuthConfig()).enabled).toBe(true);
  });

  it('supports password (case-insensitive), PIN, and biometric login with audit entries', async () => {
    const { owner } = await auth.enableAuth({
      username: 'MariaDona',
      displayName: 'Maria',
      password: 'secretPassword',
      pin: '2468',
    });

    const byPassword = await auth.loginWithPassword('mariadona', 'secretPassword');
    expect(byPassword.id).toBe(owner.id);
    expect(byPassword.lastLoginAt).toBeTruthy();

    await expect(auth.loginWithPassword('mariadona', 'bad')).rejects.toThrow();

    const byPin = await auth.loginWithPin(owner.id, '2468');
    expect(byPin.id).toBe(owner.id);

    await expect(auth.loginWithPin(owner.id, '12')).rejects.toThrow(/4 to 6/);
    await expect(auth.loginWithPin(owner.id, '9999')).rejects.toThrow();

    const bio = await auth.registerBiometric(toActor(owner), owner.id, 'cred-123', 'Windows Hello');
    const byBio = await auth.loginWithBiometric('cred-123');
    expect(byBio.id).toBe(owner.id);
    expect(byBio.biometricCount).toBe(1);

    const bios = await auth.listBiometrics(owner.id);
    expect(bios).toHaveLength(1);
    expect(bios[0].lastUsedAt).toBeTruthy();

    await auth.removeBiometric(toActor(owner), bio.id);
    expect(await auth.listBiometrics(owner.id)).toHaveLength(0);
    await expect(auth.loginWithBiometric('cred-123')).rejects.toThrow();

    const logs = await auth.listAuditLogs({ limit: 50 });
    const actions = logs.items.map((l) => l.action);
    expect(actions).toContain('auth.login');
    expect(actions).toContain('auth.login_pin');
    expect(actions).toContain('auth.login_biometric');
    expect(actions).toContain('auth.login_failed');
    expect(actions).toContain('user.biometric_added');
    expect(actions).toContain('user.biometric_removed');
  });

  it('recovers owner password and rotates recovery code', async () => {
    const { recoveryCode } = await auth.enableAuth({
      username: 'owner1',
      displayName: 'Owner',
      password: 'oldPassword',
    });

    const recovered = await auth.recoverOwnerPassword(
      'OWNER1',
      recoveryCode.toLowerCase().replace(/-/g, ' '),
      'newPassword123',
    );
    expect(recovered.recoveryCode).not.toBe(recoveryCode);

    // Old password & old recovery code no longer work
    await expect(auth.loginWithPassword('owner1', 'oldPassword')).rejects.toThrow();
    await expect(
      auth.recoverOwnerPassword('owner1', recoveryCode, 'anotherPass123'),
    ).rejects.toThrow();

    // New password works
    const loggedIn = await auth.loginWithPassword('owner1', 'newPassword123');
    expect(loggedIn.role).toBe('owner');
  });

  it('enforces flexible role permissions and protects OWNER_LOCKED_PERMISSIONS', async () => {
    const { owner } = await auth.enableAuth({
      username: 'owner1',
      displayName: 'Owner',
      password: 'ownerPassword',
    });
    const ownerActor = toActor(owner);

    const perms = await auth.getRolePermissions();
    expect(perms.owner).toHaveLength(ALL_PERMISSIONS.length);
    expect(perms.manager).toEqual(
      expect.arrayContaining(['pos.void_sale', 'products.manage', 'audit.view']),
    );
    expect(perms.manager).not.toContain('admin.settings');
    expect(perms.manager).not.toContain('admin.permissions');
    expect(perms.manager).not.toContain('audit.export');
    expect(perms.manager).not.toContain('admin.users');
    expect(perms.staff).toEqual(expect.arrayContaining(DEFAULT_ROLE_PERMISSIONS.staff));

    // Removing owner-locked permission fails
    await expect(
      auth.updateRolePermissions(ownerActor, 'owner', ['pos.sell']),
    ).rejects.toThrow(/owner-locked/i);

    // Removing all non-locked permissions from owner keeps locked ones
    await auth.updateRolePermissions(ownerActor, 'owner', [...OWNER_LOCKED_PERMISSIONS]);
    expect(await auth.hasPermission('owner', 'admin.users')).toBe(true);
    expect(await auth.hasPermission('owner', 'pos.sell')).toBe(false);

    // Toggle manager permission on
    await auth.updateRolePermissions(ownerActor, 'manager', [
      ...perms.manager,
      'admin.users',
    ]);
    expect(await auth.hasPermission('manager', 'admin.users')).toBe(true);
  });

  it('enforces user lifecycle rules and last active owner guard', async () => {
    const { owner } = await auth.enableAuth({
      username: 'owner1',
      displayName: 'Owner One',
      password: 'ownerPassword',
    });
    const ownerActor = toActor(owner);

    // Cannot deactivate or demote last active owner
    await expect(auth.updateUser(ownerActor, owner.id, { isActive: false })).rejects.toThrow(
      /last active owner/i,
    );
    await expect(auth.updateUser(ownerActor, owner.id, { role: 'manager' })).rejects.toThrow(
      /last active owner/i,
    );

    const manager = await auth.createUser(ownerActor, {
      username: 'gerente',
      displayName: 'Carlos Gerente',
      role: 'manager',
      password: 'managerPassword',
      pin: '1122',
    });
    const staff = await auth.createUser(ownerActor, {
      username: 'caixa',
      displayName: 'Ana Caixa',
      role: 'staff',
      password: 'staffPassword',
      pin: '3344',
    });

    // Manager lacks admin.users by default
    await expect(
      auth.createUser(toActor(manager), {
        username: 'outro',
        displayName: 'Outro',
        role: 'staff',
        password: 'password123',
      }),
    ).rejects.toBeInstanceOf(PermissionDeniedError);

    // Grant manager admin.users, still cannot create owner
    const currentPerms = await auth.getRolePermissions();
    await auth.updateRolePermissions(ownerActor, 'manager', [
      ...currentPerms.manager,
      'admin.users',
    ]);
    await expect(
      auth.createUser(toActor(manager), {
        username: 'fakeowner',
        displayName: 'Fake',
        role: 'owner',
        password: 'password123',
      }),
    ).rejects.toBeInstanceOf(PermissionDeniedError);

    // Clear PIN with pin: null
    const clearedPin = await auth.updateUser(ownerActor, staff.id, { pin: null });
    expect(clearedPin.hasPin).toBe(false);
    await expect(auth.loginWithPin(staff.id, '3344')).rejects.toThrow();

    // Second owner allows demoting first owner
    const owner2 = await auth.createUser(ownerActor, {
      username: 'owner2',
      displayName: 'Owner Two',
      role: 'owner',
      password: 'owner2Password',
    });
    const demoted = await auth.updateUser(toActor(owner2), owner.id, { role: 'manager' });
    expect(demoted.role).toBe('manager');

    // Now owner2 is last active owner
    await expect(auth.updateUser(toActor(owner2), owner2.id, { isActive: false })).rejects.toThrow(
      /last active owner/i,
    );
  });

  it('verifies supervisor overrides without changing lastLoginAt', async () => {
    const { owner } = await auth.enableAuth({
      username: 'owner1',
      displayName: 'Owner',
      password: 'ownerPassword',
      pin: '9876',
    });
    const manager = await auth.createUser(toActor(owner), {
      username: 'mgr',
      displayName: 'Manager',
      role: 'manager',
      password: 'mgrPassword',
      pin: '5678',
    });
    const staff = await auth.createUser(toActor(owner), {
      username: 'stf',
      displayName: 'Staff',
      role: 'staff',
      password: 'stfPassword',
      pin: '1111',
    });

    await auth.registerBiometric(toActor(owner), manager.id, 'mgr-cred', 'Touch');
    expect(manager.lastLoginAt).toBeNull();

    const byPin = await auth.verifySupervisorOverride({
      userId: manager.id,
      pin: '5678',
      requiredPermission: 'pos.void_sale',
    });
    expect(byPin.id).toBe(manager.id);
    expect(byPin.lastLoginAt).toBeNull();

    const byBio = await auth.verifySupervisorOverride({
      credentialId: 'mgr-cred',
      requiredPermission: 'pos.void_sale',
    });
    expect(byBio.id).toBe(manager.id);

    // Staff lacks pos.void_sale
    await expect(
      auth.verifySupervisorOverride({
        username: staff.username,
        pin: '1111',
        requiredPermission: 'pos.void_sale',
      }),
    ).rejects.toBeInstanceOf(PermissionDeniedError);
  });

  it('exports RFC-4180 CSV with UTF-8 BOM and proper escaping', async () => {
    await auth.recordAuditLog({
      actorUsername: 'maria, "dona"\nloja',
      actorRole: 'owner',
      action: 'product.updated',
      entityType: 'product',
      entityId: 'p-1',
      metadata: { name: 'Café, "Especial"\n500g' },
    });

    const csv = await auth.exportAuditLogsCsv({ action: 'product.updated' });
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('id,created_at,action,actor_user_id,actor_username,actor_role');
    expect(csv).toContain('"maria, ""dona""\nloja"');
    expect(csv).toContain('"{""name"":""Café, \\""Especial\\""\\n500g""}"');
  });

  it('neutralizes CSV formula injection in exported audit logs', async () => {
    await auth.recordAuditLog({
      actorUsername: '=HYPERLINK("http://evil")',
      actorRole: 'staff',
      action: 'sale.created',
      entityType: 'sale',
      entityId: '@SUM(A1)',
    });

    const csv = await auth.exportAuditLogsCsv({ action: 'sale.created' });
    expect(csv).toContain('"\'=HYPERLINK(""http://evil"")"');
    expect(csv).toContain("'@SUM(A1)");
  });

  it('filters and paginates audit logs', async () => {
    await auth.recordAuditLog({ actorUsername: 'ana', actorRole: 'staff', action: 'sale.created', entityType: 'sale', entityId: 's-1', metadata: { note: 'pix' } });
    await auth.recordAuditLog({ actorUsername: 'carlos', actorRole: 'manager', action: 'sale.voided', entityType: 'sale', entityId: 's-1', metadata: { note: 'erro' } });
    await auth.recordAuditLog({ actorUsername: 'ana', actorRole: 'staff', action: 'cash.opened', entityType: 'cash_session', entityId: 'c-1' });

    const byPrefix = await auth.listAuditLogs({ actionPrefix: 'sale.' });
    expect(byPrefix.total).toBe(2);
    expect(byPrefix.items).toHaveLength(2);

    const bySearch = await auth.listAuditLogs({ search: 'CARLOS' });
    expect(bySearch.total).toBe(1);
    expect(bySearch.items[0].action).toBe('sale.voided');

    const paged = await auth.listAuditLogs({ limit: 1, offset: 1 });
    expect(paged.total).toBe(3);
    expect(paged.items).toHaveLength(1);
  });
});

describe('createGuardedMercadinService', () => {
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

  it('delegates freely when auth is disabled', async () => {
    const core = createMercadinService(db);
    const guarded = createGuardedMercadinService(core, auth, () => null);

    const product = await guarded.createProduct({
      name: 'Arroz 5kg',
      priceCents: 2500,
      unit: 'un',
    });
    expect(product.id).toBeTruthy();
    expect((await auth.listAuditLogs()).total).toBe(0);
  });

  it('enforces permissions, supports voidSaleWithOverride, and logs mutations without secrets', async () => {
    const core = createMercadinService(db);
    let currentActor: AuthActor | null = null;
    const guarded = createGuardedMercadinService(core, auth, () => currentActor);

    const { owner } = await auth.enableAuth({
      username: 'owner',
      displayName: 'Dono',
      password: 'ownerPassword',
    });
    const staff = await auth.createUser(toActor(owner), {
      username: 'caixa1',
      displayName: 'Caixa 1',
      role: 'staff',
      password: 'staffPassword',
      pin: '4321',
    });
    const manager = await auth.createUser(toActor(owner), {
      username: 'gerente1',
      displayName: 'Gerente 1',
      role: 'manager',
      password: 'managerPassword',
      pin: '8765',
    });

    // No actor -> blocked
    await expect(
      guarded.createProduct({ name: 'Feijão', priceCents: 900, unit: 'un' }),
    ).rejects.toBeInstanceOf(PermissionDeniedError);

    // Owner creates product & adjusts stock & updates settings
    currentActor = toActor(owner);
    const product = await guarded.createProduct({
      name: 'Feijão 1kg',
      priceCents: 900,
      costCents: 500,
      stockMilli: 10000,
      unit: 'un',
    });
    await guarded.updateProduct(product.id, { priceCents: 950 });
    await guarded.recordStockEntry({
      productId: product.id,
      qtyMilli: 5000,
      unitCostCents: 520,
    });
    await guarded.recordStockAdjustment({
      productId: product.id,
      qtyDeltaMilli: -1000,
      reason: 'Avaria',
    });
    await guarded.updateStoreSettings({ storeName: 'Mercadin da Esquina', logoDataUrl: 'data:image/png;base64,HUGE' });

    // Staff can open cash session and create sale, cannot void or manage products or movements
    currentActor = toActor(staff);
    const session = await guarded.openCashSession({ openingFloatCents: 10000 });
    await expect(
      guarded.recordCashMovement({
        cashSessionId: session.id,
        type: 'sangria',
        amountCents: 2000,
        reason: 'Teste',
      }),
    ).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(guarded.softDeleteProduct(product.id)).rejects.toBeInstanceOf(
      PermissionDeniedError,
    );

    const { sale } = await guarded.createSale({
      cashSessionId: session.id,
      items: [{ productId: product.id, qtyMilli: 1000 }],
      payments: [{ method: 'cash', amountCents: 950, receivedCents: 1000 }],
    });

    await expect(guarded.voidSale(sale.id, 'Erro')).rejects.toBeInstanceOf(
      PermissionDeniedError,
    );

    // Supervisor override allows voiding sale and records both actor and authorizer
    const authorizer = await auth.verifySupervisorOverride({
      userId: manager.id,
      pin: '8765',
      requiredPermission: 'pos.void_sale',
    });
    const voided = await guarded.voidSaleWithOverride(sale.id, 'Cliente desistiu', authorizer);
    expect(voided.status).toBe('voided');

    const voidLogs = await auth.listAuditLogs({ action: 'sale.voided' });
    expect(voidLogs.total).toBe(1);
    expect(voidLogs.items[0].actorUserId).toBe(staff.id);
    expect(voidLogs.items[0].actorUsername).toBe('caixa1');
    expect(voidLogs.items[0].authorizerUserId).toBe(manager.id);
    expect(voidLogs.items[0].authorizerUsername).toBe('gerente1');
    expect(voidLogs.items[0].entityId).toBe(sale.id);

    // Ensure huge logoDataUrl wasn't dumped into audit log metadata
    const settingsLogs = await auth.listAuditLogs({ action: 'settings.updated' });
    expect(settingsLogs.items[0].metadataJson).not.toContain('HUGE');
    expect(settingsLogs.items[0].metadataJson).toContain('storeName');

    // Close cash session as staff
    const closed = await guarded.closeCashSession({
      cashSessionId: session.id,
      countedCashCents: 10000,
    });
    expect(closed.status).toBe('closed');
  });

  it('reports biometry unavailable cleanly in Node runtime', async () => {
    expect(await isBiometryAvailable()).toBe(false);
  });
});

describe('security hardening', () => {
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

  it('uses 600k PBKDF2 iterations for new hashes, verifies legacy 100k hashes, and rehashes on login', async () => {
    const fresh = await hashSecret('strong-pass');
    expect(fresh.hash).toMatch(/^pbkdf2\$600000\$[0-9a-f]{64}$/);
    expect(await verifySecret('strong-pass', fresh.hash, fresh.salt)).toBe(true);
    expect(await verifySecret('wrong-pass', fresh.hash, fresh.salt)).toBe(false);
    expect(await verifySecret('strong-pass', 'pbkdf2$999999999$abcd', fresh.salt)).toBe(false);

    // Create owner, then downgrade stored hash to legacy raw hex (100k iterations)
    const { owner } = await auth.enableAuth({
      username: 'legacy',
      displayName: 'Legacy Owner',
      password: 'legacyPassword',
    });
    const encoder = new TextEncoder();
    const saltBytes = new Uint8Array(16).fill(7);
    const key = await globalThis.crypto.subtle.importKey(
      'raw',
      encoder.encode('legacyPassword'),
      'PBKDF2',
      false,
      ['deriveBits'],
    );
    const bits = await globalThis.crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: 100_000 },
      key,
      256,
    );
    const legacyHash = Array.from(new Uint8Array(bits))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const legacySalt = Array.from(saltBytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    await db.execute('UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?', [
      legacyHash,
      legacySalt,
      owner.id,
    ]);

    expect(await verifySecret('legacyPassword', legacyHash, legacySalt)).toBe(true);
    await auth.loginWithPassword('legacy', 'legacyPassword');
    const row = await db.queryOne<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE id = ?',
      [owner.id],
    );
    expect(row?.password_hash).toMatch(/^pbkdf2\$600000\$/);
  });

  it('rate limits login, supervisor override, enableAuth, disableAuth, and recoverOwnerPassword', async () => {
    const { owner, recoveryCode } = await auth.enableAuth({
      username: 'owner',
      displayName: 'Owner',
      password: 'ownerPassword',
      pin: '1357',
    });

    // loginWithPassword locks out after 5 failures
    for (let i = 0; i < 4; i++) {
      await expect(auth.loginWithPassword('owner', 'wrong')).rejects.toThrow(/Invalid username or password/);
    }
    await expect(auth.loginWithPassword('owner', 'wrong')).rejects.toThrow(/Too many failed attempts/);
    await expect(auth.loginWithPassword('owner', 'ownerPassword')).rejects.toThrow(/Too many failed attempts/);

    // loginWithPin locks out after 5 failures
    for (let i = 0; i < 4; i++) {
      await expect(auth.loginWithPin(owner.id, '0000')).rejects.toThrow(/Invalid PIN/);
    }
    await expect(auth.loginWithPin(owner.id, '0000')).rejects.toThrow(/Too many failed attempts/);
    await expect(auth.loginWithPin(owner.id, '1357')).rejects.toThrow(/Too many failed attempts/);

    // verifySupervisorOverride locks out after 5 failures
    for (let i = 0; i < 4; i++) {
      await expect(
        auth.verifySupervisorOverride({
          userId: owner.id,
          pin: '9999',
          requiredPermission: 'pos.void_sale',
        }),
      ).rejects.toThrow(/Invalid supervisor credentials/);
    }
    await expect(
      auth.verifySupervisorOverride({
        userId: owner.id,
        pin: '9999',
        requiredPermission: 'pos.void_sale',
      }),
    ).rejects.toThrow(/Too many failed attempts/);
    await expect(
      auth.verifySupervisorOverride({
        userId: owner.id,
        pin: '1357',
        requiredPermission: 'pos.void_sale',
      }),
    ).rejects.toThrow(/Too many failed attempts/);

    // disableAuth locks out after 5 failures
    for (let i = 0; i < 4; i++) {
      await expect(auth.disableAuth(owner, 'wrong')).rejects.toThrow(/Invalid password/);
    }
    await expect(auth.disableAuth(owner, 'wrong')).rejects.toThrow(/Too many failed attempts/);
    await expect(auth.disableAuth(owner, 'ownerPassword')).rejects.toThrow(/Too many failed attempts/);

    // recoverOwnerPassword locks out after 5 failures (without destroying recovery code)
    for (let i = 0; i < 4; i++) {
      await expect(
        auth.recoverOwnerPassword('owner', 'AAAA-BBBB-CCCC-DDDD', 'newPassword123'),
      ).rejects.toThrow(/Invalid owner username or recovery code/);
    }
    await expect(
      auth.recoverOwnerPassword('owner', 'AAAA-BBBB-CCCC-DDDD', 'newPassword123'),
    ).rejects.toThrow(/Too many failed attempts/);
    await expect(
      auth.recoverOwnerPassword('owner', recoveryCode, 'newPassword123'),
    ).rejects.toThrow(/Too many failed attempts/);

    // enableAuth re-enable path locks out after 5 failures
    await db.execute('DELETE FROM auth_rate_limits WHERE scope = ?', ['disable_auth']);
    await auth.disableAuth(owner, 'ownerPassword');
    for (let i = 0; i < 4; i++) {
      await expect(
        auth.enableAuth({ username: 'owner', displayName: 'Owner', password: 'wrong' }),
      ).rejects.toThrow(/Invalid owner credentials/);
    }
    await expect(
      auth.enableAuth({ username: 'owner', displayName: 'Owner', password: 'wrong' }),
    ).rejects.toThrow(/Too many failed attempts/);
    await expect(
      auth.enableAuth({ username: 'owner', displayName: 'Owner', password: 'ownerPassword' }),
    ).rejects.toThrow(/Too many failed attempts/);
  });

  it('invalidates prior sessionVersion after recoverOwnerPassword, role change, or deactivation', async () => {
    const core = createMercadinService(db);
    let currentActor: AuthActor | null = null;
    const guarded = createGuardedMercadinService(core, auth, () => currentActor);

    const { owner, recoveryCode } = await auth.enableAuth({
      username: 'owner',
      displayName: 'Owner',
      password: 'ownerPassword',
    });
    expect(owner.sessionVersion).toBe(1);
    const staleOwner: AuthActor = { ...toActor(owner), sessionVersion: owner.sessionVersion };
    currentActor = staleOwner;

    // Works before recovery
    const prod = await guarded.createProduct({ name: 'Pão', priceCents: 100, costCents: 40, unit: 'un' });
    expect(prod.id).toBeTruthy();

    // Recover owner password bumps sessionVersion
    const recovered = await auth.recoverOwnerPassword('owner', recoveryCode, 'newOwnerPass123');
    expect(recovered.owner.sessionVersion).toBeGreaterThan(1);

    // Old sessionVersion is rejected by guarded service and AuthService
    await expect(
      guarded.createProduct({ name: 'Blocked', priceCents: 100, unit: 'un' }),
    ).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(
      auth.updateAuthSettings(staleOwner, { autoLockMinutes: 5 }),
    ).rejects.toBeInstanceOf(PermissionDeniedError);

    // Fresh sessionVersion works
    currentActor = { ...toActor(recovered.owner), sessionVersion: recovered.owner.sessionVersion };
    expect((await guarded.listProducts()).length).toBe(1);
  });

  it('enforces biometric allowedOperations, optional step-up verification, and does not update lastUsedAt on denied override', async () => {
    const { owner } = await auth.enableAuth({
      username: 'owner',
      displayName: 'Owner',
      password: 'ownerPassword',
      pin: '2222',
    });
    const staff = await auth.createUser(owner, {
      username: 'staff1',
      displayName: 'Staff One',
      role: 'staff',
      password: 'staffPassword',
      pin: '3333',
    });

    // Wrong step-up password is rejected
    await expect(
      auth.registerBiometric(owner, owner.id, 'cred-stepup-bad', 'Bad', {
        stepUp: { password: 'wrong' },
      }),
    ).rejects.toThrow(/Step-up verification failed/);

    // Login-only credential succeeds for login, fails for supervisor override
    const loginOnly = await auth.registerBiometric(owner, owner.id, 'cred-login-only', 'Phone', {
      allowedOperations: ['login'],
      stepUp: { password: 'ownerPassword' },
    });
    expect(loginOnly.allowedOperations).toEqual(['login']);
    expect((await auth.loginWithBiometric('cred-login-only')).id).toBe(owner.id);
    await expect(
      auth.verifySupervisorOverride({
        credentialId: 'cred-login-only',
        requiredPermission: 'pos.void_sale',
      }),
    ).rejects.toBeInstanceOf(PermissionDeniedError);

    // Denied supervisor override must NOT update lastUsedAt
    const staffBio = await auth.registerBiometric(owner, staff.id, 'cred-staff', 'Staff Bio');
    await expect(
      auth.verifySupervisorOverride({
        credentialId: 'cred-staff',
        requiredPermission: 'pos.void_sale',
      }),
    ).rejects.toBeInstanceOf(PermissionDeniedError);
    const staffBiosAfter = await auth.listBiometrics(staff.id, owner);
    expect(staffBiosAfter.find((b) => b.id === staffBio.id)?.lastUsedAt).toBeNull();
  });

  it('enforces read permissions, cost redaction, and authenticated actor in voidSaleWithOverride', async () => {
    const core = createMercadinService(db);
    let currentActor: AuthActor | null = null;
    const guarded = createGuardedMercadinService(core, auth, () => currentActor);

    const { owner } = await auth.enableAuth({
      username: 'owner',
      displayName: 'Owner',
      password: 'ownerPassword',
      pin: '1234',
    });
    const staff = await auth.createUser(owner, {
      username: 'caixa',
      displayName: 'Caixa',
      role: 'staff',
      password: 'staffPassword',
    });
    const restricted = await auth.createUser(owner, {
      username: 'min',
      displayName: 'Minimal',
      role: 'staff',
      password: 'minPassword',
    });

    currentActor = owner;
    const product = await guarded.createProduct({
      name: 'Café',
      priceCents: 1500,
      costCents: 700,
      stockMilli: 10000,
      unit: 'un',
    });
    await guarded.recordStockEntry({
      productId: product.id,
      qtyMilli: 5000,
      unitCostCents: 680,
    });
    const session = await guarded.openCashSession({ openingFloatCents: 5000 });
    const { sale } = await guarded.createSale({
      cashSessionId: session.id,
      items: [{ productId: product.id, qtyMilli: 1000 }],
      payments: [{ method: 'cash', amountCents: 1500, receivedCents: 1500 }],
    });

    // Unauthenticated reads are denied
    currentActor = null;
    await expect(guarded.listProducts()).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(guarded.listStockLedger()).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(guarded.listCashSessions()).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(guarded.getOpenCashSession()).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(guarded.listSales()).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(guarded.listSavedPurchases()).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(guarded.getDailySummary()).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(guarded.listCustomers()).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(guarded.listLoyaltyLedger()).rejects.toBeInstanceOf(PermissionDeniedError);

    // Unauthenticated voidSaleWithOverride is rejected
    await expect(
      guarded.voidSaleWithOverride(sale.id, 'no actor', owner),
    ).rejects.toBeInstanceOf(PermissionDeniedError);

    // getStoreSettings remains readable before login (for login screen branding/i18n)
    expect((await guarded.getStoreSettings()).storeName).toBeTruthy();

    // Staff cannot see product costs or stock unit costs, and cannot read daily summary
    currentActor = staff;
    const staffProducts = await guarded.listProducts();
    expect(staffProducts[0].costCents).toBe(0);
    const staffLedger = await guarded.listStockLedger();
    expect(staffLedger[0].unitCostCents).toBe(0);
    await expect(guarded.getDailySummary()).rejects.toBeInstanceOf(PermissionDeniedError);

    // Owner sees full weighted-average cost (10*700 + 5*680)/15 = 693 and summary
    currentActor = owner;
    expect((await guarded.listProducts())[0].costCents).toBe(693);
    const ownerLedger = await guarded.listStockLedger();
    expect(ownerLedger.find((e) => e.type === 'entrada_compra')?.unitCostCents).toBe(680);
    expect((await guarded.getDailySummary()).estimatedProfitCents).toBeGreaterThan(0);

    // Revoking all staff permissions blocks reads immediately
    await auth.updateRolePermissions(owner, 'staff', []);
    currentActor = restricted;
    await expect(guarded.listProducts()).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(guarded.listCustomers()).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(guarded.listSales()).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(guarded.listCashSessions()).rejects.toBeInstanceOf(PermissionDeniedError);
  });

  it('validates recordAuditLog input, blocks actor spoofing when actor is supplied, enforces optional RBAC, and caps CSV export', async () => {
    const { owner } = await auth.enableAuth({
      username: 'owner',
      displayName: 'Owner',
      password: 'ownerPassword',
    });
    const staff = await auth.createUser(owner, {
      username: 'staff1',
      displayName: 'Staff One',
      role: 'staff',
      password: 'staffPassword',
    });

    // Invalid action / oversized metadata rejected
    await expect(auth.recordAuditLog({ action: 'INVALID ACTION!' })).rejects.toThrow();
    await expect(
      auth.recordAuditLog({ action: 'sale.created', metadata: 'x'.repeat(20_000) }),
    ).rejects.toThrow();

    // Spoofing actor fields rejected when actor is supplied
    await expect(
      auth.recordAuditLog(
        { action: 'sale.created', actorUserId: owner.id, actorRole: 'owner' },
        staff,
      ),
    ).rejects.toBeInstanceOf(PermissionDeniedError);

    // Optional actor RBAC checks
    await expect(auth.listAuditLogs({}, staff)).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(auth.exportAuditLogsCsv({}, staff)).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(auth.listUsers({ includeInactive: true }, staff)).rejects.toBeInstanceOf(
      PermissionDeniedError,
    );
    await expect(auth.listBiometrics(owner.id, staff)).rejects.toBeInstanceOf(PermissionDeniedError);

    // Owner succeeds
    expect((await auth.listAuditLogs({}, owner)).total).toBeGreaterThanOrEqual(2);
    expect(await auth.exportAuditLogsCsv({}, owner)).toContain('id,created_at,action');
    expect((await auth.listUsers({ includeInactive: true }, owner)).length).toBe(2);
    expect(await auth.listBiometrics(staff.id, owner)).toEqual([]);

    // Export cap clamps oversized limit
    await auth.recordAuditLog({ action: 'sale.created', entityId: 's-1' });
    const csvLimited = await auth.exportAuditLogsCsv({ limit: 1 }, owner);
    const dataRows = csvLimited.replace(/^\uFEFF/, '').trim().split('\r\n');
    expect(dataRows).toHaveLength(2); // header + 1 row
  });
});
