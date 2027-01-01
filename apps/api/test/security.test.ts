import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createMercadinService, runMigrations } from '@mercadin/core';
import { BetterSqlite3Adapter } from '@mercadin/core/node';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig, type ApiConfig } from '../src/config.js';
import { createLogger } from '../src/logger.js';
import { restoreLatestSnapshotIfEnabled } from '../src/restore.js';
import { DailyQuota, RateLimiter, getClientIp } from '../src/security.js';
import { createApiServer } from '../src/server.js';
import { LocalDiskSnapshotStorage } from '../src/storage/index.js';

const tempDirs: string[] = [];
const limiters: RateLimiter[] = [];
const servers: Array<{ server: http.Server; db: BetterSqlite3Adapter }> = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeFakeSqlite(label: string): Buffer {
  const buf = Buffer.alloc(128, 0);
  buf.write('SQLite format 3\0', 0, 'utf8');
  buf.write(label, 32, 'utf8');
  return buf;
}

function makeFakeReq(
  remoteAddress: string,
  headers: Record<string, string | string[] | undefined> = {},
): http.IncomingMessage {
  return {
    headers,
    socket: { remoteAddress },
  } as unknown as http.IncomingMessage;
}

afterEach(async () => {
  while (limiters.length > 0) {
    limiters.pop()?.dispose();
  }
  while (servers.length > 0) {
    const entry = servers.pop();
    if (!entry) continue;
    await new Promise<void>((resolve) => entry.server.close(() => resolve()));
    await entry.db.close();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
});

describe('RateLimiter hardening', () => {
  it('bounds bucket map size with LRU eviction', () => {
    const limiter = new RateLimiter(60_000, 5, { maxBuckets: 3, cleanupIntervalMs: 0 });
    limiters.push(limiter);

    const t = 1_000_000;
    expect(limiter.check('ip-1', t).allowed).toBe(true);
    expect(limiter.check('ip-2', t).allowed).toBe(true);
    expect(limiter.check('ip-3', t).allowed).toBe(true);
    expect(limiter.size).toBe(3);

    // Touch ip-1 so ip-2 becomes the oldest (LRU).
    expect(limiter.check('ip-1', t).allowed).toBe(true);
    expect(limiter.check('ip-4', t).allowed).toBe(true);
    expect(limiter.size).toBe(3);
  });

  it('prunes expired buckets via pruneExpired', () => {
    const limiter = new RateLimiter(1_000, 5, { cleanupIntervalMs: 0 });
    limiters.push(limiter);

    const t = 10_000;
    limiter.check('stale-ip', t);
    limiter.check('fresh-ip', t + 1_500);
    expect(limiter.size).toBe(2);

    limiter.pruneExpired(t + 2_000);
    expect(limiter.size).toBe(1);
  });

  it('prevents 2x boundary burst with weighted sliding window counter', () => {
    const limiter = new RateLimiter(10_000, 2, { cleanupIntervalMs: 0 });
    limiters.push(limiter);

    const t0 = 100_000;
    expect(limiter.check('client', t0).allowed).toBe(true);
    expect(limiter.check('client', t0 + 100).allowed).toBe(true);
    expect(limiter.check('client', t0 + 200).allowed).toBe(false);

    // Just after the window boundary, previous window weight is still ~100%.
    expect(limiter.check('client', t0 + 10_100).allowed).toBe(false);

    // Halfway through the next window, weight drops to ~0.5 -> 1 request allowed.
    expect(limiter.check('client', t0 + 15_100).allowed).toBe(true);
  });
});

describe('DailyQuota', () => {
  it('enforces daily max and resets on next UTC day', () => {
    const quota = new DailyQuota(2);
    const day1 = Date.parse('2027-01-01T12:00:00.000Z');
    const day2 = Date.parse('2027-01-02T00:00:01.000Z');

    expect(quota.check(day1).allowed).toBe(true);
    expect(quota.check(day1).allowed).toBe(true);
    expect(quota.check(day1).allowed).toBe(false);
    expect(quota.check(day2).allowed).toBe(true);
  });
});

describe('getClientIp proxy trust hardening', () => {
  it('ignores X-Forwarded-For when trustProxy is false', () => {
    const req = makeFakeReq('203.0.113.10', { 'x-forwarded-for': '198.51.100.1' });
    expect(getClientIp(req, false)).toBe('203.0.113.10');
  });

  it('uses rightmost N-th valid hop and rejects invalid IPs', () => {
    const spoofed = makeFakeReq('10.0.0.1', {
      'x-forwarded-for': '1.2.3.4, 198.51.100.77',
    });
    expect(getClientIp(spoofed, true, 1)).toBe('198.51.100.77');
    expect(getClientIp(spoofed, true, 2)).toBe('1.2.3.4');

    const malformed = makeFakeReq('10.0.0.1', {
      'x-forwarded-for': 'not-an-ip-at-all',
    });
    expect(getClientIp(malformed, true, 1)).toBe('10.0.0.1');
  });
});

describe('Snapshot integrity & symlink protections', () => {
  it('writes SHA-256 manifest, verifies on load, and rejects tampering or missing manifest', async () => {
    const dir = await makeTempDir('mercadin-snap-int-');
    const storage = new LocalDiskSnapshotStorage(dir);

    const meta = await storage.saveSnapshot(Buffer.from('good-data'), 'test');
    expect(meta.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect((await storage.loadSnapshot(meta.id))?.toString('utf8')).toBe('good-data');

    // Tamper snapshot file -> rejected.
    await fs.writeFile(path.join(dir, meta.id), Buffer.from('evil-data'));
    await expect(storage.loadSnapshot(meta.id)).rejects.toThrow(/integrity check failed/i);

    // Delete manifest -> rejected by default.
    await fs.unlink(path.join(dir, `${meta.id}.meta.json`));
    await expect(storage.loadSnapshot(meta.id)).rejects.toThrow(/manifest missing/i);
  });

  it('signs and verifies snapshots with HMAC-SHA256 when signingKey is set', async () => {
    const dir = await makeTempDir('mercadin-snap-hmac-');
    const key = 'a-very-strong-deployment-signing-key-32bytes';
    const writer = new LocalDiskSnapshotStorage(dir, { signingKey: key });
    const meta = await writer.saveSnapshot(Buffer.from('signed-data'), 'hmac');
    expect(meta.signature).toMatch(/^[0-9a-f]{64}$/);

    // Correct key succeeds.
    expect((await writer.loadSnapshot(meta.id))?.toString('utf8')).toBe('signed-data');

    // Wrong key fails.
    const wrongReader = new LocalDiskSnapshotStorage(dir, { signingKey: 'wrong-key' });
    await expect(wrongReader.loadSnapshot(meta.id)).rejects.toThrow(/HMAC mismatch/i);

    // Unsigned reader fails closed on signed snapshot.
    const unsignedReader = new LocalDiskSnapshotStorage(dir);
    await expect(unsignedReader.loadSnapshot(meta.id)).rejects.toThrow(/SNAPSHOT_SIGNING_KEY/i);
  });

  it('ignores and refuses to read symlinks in snapshot directory', async () => {
    const dir = await makeTempDir('mercadin-snap-sym-');
    const outsideDir = await makeTempDir('mercadin-snap-out-');
    const secretFile = path.join(outsideDir, 'secret.sqlite');
    await fs.writeFile(secretFile, Buffer.from('top-secret'));

    const linkName = '2027-01-01T00-00-00-000Z-evil.sqlite';
    const linkPath = path.join(dir, linkName);
    try {
      await fs.symlink(secretFile, linkPath);
    } catch (err) {
      // Windows without Developer Mode/admin cannot create file symlinks; skip gracefully.
      if ((err as NodeJS.ErrnoException).code === 'EPERM') {
        return;
      }
      throw err;
    }

    const storage = new LocalDiskSnapshotStorage(dir);
    expect(await storage.listSnapshots()).toEqual([]);
    await expect(storage.loadSnapshot(linkName)).rejects.toThrow(/non-regular|symlink/i);
  });
});

describe('restoreLatestSnapshotIfEnabled', () => {
  it('refuses auto-restore by default to prevent rolling back revoked state', async () => {
    const dir = await makeTempDir('mercadin-restore-off-');
    const dbPath = path.join(dir, 'app.sqlite');
    const snapDir = path.join(dir, 'snaps');
    const storage = new LocalDiskSnapshotStorage(snapDir);
    await storage.saveSnapshot(makeFakeSqlite('v1'), 'boot');

    const logs: string[] = [];
    const logger = createLogger('warn', { write: (line) => logs.push(line) });
    const config = {
      ...loadConfig({}),
      databasePath: dbPath,
      snapshotLocalDir: snapDir,
      snapshotAutoRestore: false,
    };

    const result = await restoreLatestSnapshotIfEnabled({ config, storage, logger });
    expect(result).toEqual({ restored: false, reason: 'auto_restore_disabled' });
    await expect(fs.access(dbPath)).rejects.toThrow();
    expect(logs.some((line) => line.includes('snapshot_auto_restore_disabled'))).toBe(true);
  });

  it('restores verified SQLite snapshot only when SNAPSHOT_AUTO_RESTORE=true', async () => {
    const dir = await makeTempDir('mercadin-restore-on-');
    const dbPath = path.join(dir, 'app.sqlite');
    const snapDir = path.join(dir, 'snaps');
    const signingKey = 'deployment-hmac-key-for-restore-test-12345';
    const storage = new LocalDiskSnapshotStorage(snapDir, { signingKey });
    const payload = makeFakeSqlite('verified-db');
    const saved = await storage.saveSnapshot(payload, 'shutdown');

    const logger = createLogger('warn', { write: () => {} });
    const config = {
      ...loadConfig({}),
      databasePath: dbPath,
      snapshotLocalDir: snapDir,
      snapshotAutoRestore: true,
      snapshotSigningKey: signingKey,
    };

    const result = await restoreLatestSnapshotIfEnabled({ config, storage, logger });
    expect(result).toEqual({ restored: true, id: saved.id });
    const restored = await fs.readFile(dbPath);
    expect(restored.equals(payload)).toBe(true);
  });

  it('rejects non-SQLite snapshot data even if checksum and signature are valid', async () => {
    const dir = await makeTempDir('mercadin-restore-bad-');
    const dbPath = path.join(dir, 'app.sqlite');
    const snapDir = path.join(dir, 'snaps');
    const storage = new LocalDiskSnapshotStorage(snapDir);
    await storage.saveSnapshot(Buffer.from('not-a-sqlite-file'), 'bad');

    const logger = createLogger('error', { write: () => {} });
    const config = {
      ...loadConfig({}),
      databasePath: dbPath,
      snapshotLocalDir: snapDir,
      snapshotAutoRestore: true,
    };

    await expect(restoreLatestSnapshotIfEnabled({ config, storage, logger })).rejects.toThrow(
      /not a valid SQLite/i,
    );
  });
});

describe('HTTP endpoint security hardening', () => {
  async function startServer(
    overrides: Partial<ApiConfig> = {},
    opts: { withStatic?: boolean; useFileDb?: boolean; fetchImpl?: typeof fetch } = {},
  ): Promise<string> {
    const tempDir = await makeTempDir('mercadin-sec-srv-');
    const dbPath = opts.useFileDb ? path.join(tempDir, 'db.sqlite') : ':memory:';
    const staticDir = opts.withStatic ? path.join(tempDir, 'static') : null;
    if (staticDir) {
      await fs.mkdir(staticDir, { recursive: true });
      await fs.writeFile(path.join(staticDir, 'index.html'), '<h1>ok</h1>');
    }

    const db = new BetterSqlite3Adapter(dbPath);
    await db.init();
    await runMigrations(db);
    const service = createMercadinService(db);
    const storage = new LocalDiskSnapshotStorage(path.join(tempDir, 'snaps'));
    const config: ApiConfig = {
      ...loadConfig({}),
      staticDir,
      ...overrides,
    };

    const server = createApiServer({
      config,
      db,
      service,
      storage,
      logger: createLogger('error', { write: () => {} }),
      dbPath,
      fetchImpl: opts.fetchImpl,
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    servers.push({ server, db });
    return `http://127.0.0.1:${port}`;
  }

  it('rate limits /health and trims fingerprinting fields from /health and /api/v1/info', async () => {
    const baseUrl = await startServer({ rateLimitMax: 2 });

    const h1 = await fetch(`${baseUrl}/health`);
    expect(h1.status).toBe(200);
    const hBody = (await h1.json()) as Record<string, unknown>;
    expect(hBody.status).toBe('ok');
    expect(hBody.storage).toBeUndefined();
    expect(hBody.uptimeSeconds).toBeUndefined();
    expect(hBody.version).toBeUndefined();

    expect((await fetch(`${baseUrl}/health`)).status).toBe(200);
    expect((await fetch(`${baseUrl}/health`)).status).toBe(429);

    // /api/v1/info uses generalLimiter, not healthLimiter, and trims sensitive metadata.
    const infoRes = await fetch(`${baseUrl}/api/v1/info`);
    expect(infoRes.status).toBe(200);
    const infoBody = (await infoRes.json()) as Record<string, unknown>;
    expect(infoBody.storage).toBeUndefined();
    expect(infoBody.authProtectedSnapshots).toBeUndefined();
    expect(infoBody.aiProxyModel).toBeUndefined();
  });

  it('isolates /api/v1/snapshots rate limiter from mutation spam', async () => {
    const baseUrl = await startServer(
      { apiAdminToken: 'secret-admin', rateLimitSensitiveMax: 2, rateLimitMax: 20 },
      { useFileDb: true },
    );

    // Exhaust sensitiveLimiter via /api/v1/products POSTs.
    expect(
      (
        await fetch(`${baseUrl}/api/v1/products`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Item 1', priceCents: 100, unit: 'un' }),
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await fetch(`${baseUrl}/api/v1/products`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Item 2', priceCents: 100, unit: 'un' }),
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await fetch(`${baseUrl}/api/v1/products`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Item 3', priceCents: 100, unit: 'un' }),
        })
      ).status,
    ).toBe(429);

    // Admin snapshot endpoint must still work.
    const snapRes = await fetch(`${baseUrl}/api/v1/snapshots`, {
      headers: { Authorization: 'Bearer secret-admin' },
    });
    expect(snapRes.status).toBe(200);
  });

  it('rate limits static file serving', async () => {
    const baseUrl = await startServer({ rateLimitMax: 120 }, { withStatic: true });
    let lastStatus = 200;
    for (let i = 0; i < 121; i += 1) {
      lastStatus = (await fetch(`${baseUrl}/`)).status;
    }
    expect(lastStatus).toBe(429);
  });

  it('supports AI_PROXY_REQUIRE_AUTH and enforces AI_DAILY_QUOTA_MAX', async () => {
    const fakeDraft = {
      supplierName: null,
      documentDate: null,
      rawNotes: null,
      items: [
        {
          rawName: 'Arroz 1kg',
          ean: null,
          unit: 'un',
          quantity: 1,
          packageCount: null,
          unitsPerPackage: null,
          unitCostCents: 500,
          totalCostCents: 500,
          confidence: 0.9,
          notes: null,
        },
      ],
    };
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: JSON.stringify(fakeDraft) }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );

    const baseUrl = await startServer(
      {
        geminiApiKey: 'test-key',
        apiAdminToken: 'admin-token-xyz',
        aiProxyRequireAuth: true,
        aiDailyQuotaMax: 1,
        aiRateLimitMax: 10,
      },
      { fetchImpl: mockFetch },
    );

    const unauth = await fetch(`${baseUrl}/api/v1/ai/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'text', text: '1x Arroz' }),
    });
    expect(unauth.status).toBe(401);

    const ok = await fetch(`${baseUrl}/api/v1/ai/extract`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer admin-token-xyz',
      },
      body: JSON.stringify({ kind: 'text', text: '1x Arroz' }),
    });
    expect(ok.status).toBe(200);

    const quotaExceeded = await fetch(`${baseUrl}/api/v1/ai/extract`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer admin-token-xyz',
      },
      body: JSON.stringify({ kind: 'text', text: '1x Arroz' }),
    });
    expect(quotaExceeded.status).toBe(429);
  });
});
