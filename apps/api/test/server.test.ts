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
import { createApiServer } from '../src/server.js';
import { LocalDiskSnapshotStorage } from '../src/storage/index.js';

interface TestContext {
  server: http.Server;
  baseUrl: string;
  db: BetterSqlite3Adapter;
  tempDir?: string;
}

const activeContexts: TestContext[] = [];

async function startTestServer(
  overrides: Partial<ApiConfig> = {},
  options: { useFileDb?: boolean; withStatic?: boolean } = {},
): Promise<TestContext> {
  const needsTemp = options.useFileDb || options.withStatic;
  const tempDir = needsTemp ? await fs.mkdtemp(path.join(os.tmpdir(), 'mercadin-api-')) : undefined;

  const dbPath = options.useFileDb && tempDir ? path.join(tempDir, 'test.sqlite') : ':memory:';
  const snapDir = tempDir ? path.join(tempDir, 'snapshots') : os.tmpdir();
  const staticDir = options.withStatic && tempDir ? path.join(tempDir, 'public') : null;

  if (staticDir) {
    await fs.mkdir(staticDir, { recursive: true });
    await fs.writeFile(path.join(staticDir, 'index.html'), '<!doctype html><title>Mercadin</title>');
  }

  const db = new BetterSqlite3Adapter(dbPath);
  await db.init();
  await runMigrations(db);
  const service = createMercadinService(db);

  const config: ApiConfig = {
    ...loadConfig({}),
    staticDir,
    ...overrides,
  };
  const logger = createLogger('error', { write: () => {} });
  const storage = new LocalDiskSnapshotStorage(snapDir);

  const server = createApiServer({ config, db, service, storage, logger, dbPath });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  const ctx: TestContext = { server, baseUrl: `http://127.0.0.1:${port}`, db, tempDir };
  activeContexts.push(ctx);
  return ctx;
}

afterEach(async () => {
  while (activeContexts.length > 0) {
    const ctx = activeContexts.pop();
    if (!ctx) continue;
    await new Promise<void>((resolve) => ctx.server.close(() => resolve()));
    await ctx.db.close();
    if (ctx.tempDir) {
      await fs.rm(ctx.tempDir, { recursive: true, force: true });
    }
  }
});

describe('apps/api HTTP server', () => {
  it('returns /health with security headers', async () => {
    const { baseUrl } = await startTestServer();
    const res = await fetch(`${baseUrl}/health`);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");

    const body = (await res.json()) as Record<string, unknown>;
    expect(body.status).toBe('ok');
    expect(body.db).toBe('ok');
    expect(body.service).toBe('@mercadin/api');
  });

  it('enforces strict CORS allowlist', async () => {
    const { baseUrl } = await startTestServer({
      corsOrigins: ['http://allowed.local:5173'],
    });

    const allowed = await fetch(`${baseUrl}/api/v1/info`, {
      headers: { Origin: 'http://allowed.local:5173' },
    });
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get('access-control-allow-origin')).toBe('http://allowed.local:5173');

    const denied = await fetch(`${baseUrl}/api/v1/info`, {
      headers: { Origin: 'http://evil.example' },
    });
    expect(denied.status).toBe(200);
    expect(denied.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('creates and lists products with zod validation', async () => {
    const { baseUrl } = await startTestServer();

    const invalid = await fetch(`${baseUrl}/api/v1/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '', priceCents: -10, unit: 'un' }),
    });
    expect(invalid.status).toBe(400);

    const created = await fetch(`${baseUrl}/api/v1/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Café Torrado 500g',
        priceCents: 1890,
        unit: 'un',
        ean: '7891000200201',
      }),
    });
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as { product: { name: string; priceCents: number } };
    expect(createdBody.product.name).toBe('Café Torrado 500g');
    expect(createdBody.product.priceCents).toBe(1890);

    const list = await fetch(`${baseUrl}/api/v1/products?search=Caf%C3%A9`);
    expect(list.status).toBe(200);
    const listBody = (await list.json()) as { products: Array<{ name: string }> };
    expect(listBody.products).toHaveLength(1);
  });

  it('rejects oversized JSON bodies with 413', async () => {
    const { baseUrl } = await startTestServer();
    const bigPayload = JSON.stringify({ name: 'x'.repeat(1_100_000), priceCents: 100, unit: 'un' });
    const res = await fetch(`${baseUrl}/api/v1/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: bigPayload,
    });
    expect(res.status).toBe(413);
  });

  it('rate limits requests with 429 and Retry-After', async () => {
    const { baseUrl } = await startTestServer({ rateLimitMax: 2, rateLimitWindowMs: 60_000 });

    expect((await fetch(`${baseUrl}/api/v1/info`)).status).toBe(200);
    expect((await fetch(`${baseUrl}/api/v1/info`)).status).toBe(200);
    const limited = await fetch(`${baseUrl}/api/v1/info`);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();
  });

  it('fails closed on /api/v1/snapshots when token is unset and protects when set', async () => {
    const closed = await startTestServer({ apiAdminToken: null });
    expect((await fetch(`${closed.baseUrl}/api/v1/snapshots`)).status).toBe(503);

    const secured = await startTestServer(
      { apiAdminToken: 'test-admin-token-123' },
      { useFileDb: true },
    );

    expect((await fetch(`${secured.baseUrl}/api/v1/snapshots`)).status).toBe(401);
    expect(
      (
        await fetch(`${secured.baseUrl}/api/v1/snapshots`, {
          headers: { Authorization: 'Bearer wrong-token' },
        })
      ).status,
    ).toBe(401);

    const created = await fetch(`${secured.baseUrl}/api/v1/snapshots`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-admin-token-123' },
    });
    expect(created.status).toBe(201);

    const list = await fetch(`${secured.baseUrl}/api/v1/snapshots`, {
      headers: { Authorization: 'Bearer test-admin-token-123' },
    });
    expect(list.status).toBe(200);
    const listBody = (await list.json()) as { snapshots: Array<{ id: string }> };
    expect(listBody.snapshots).toHaveLength(1);
  });

  it('serves static SPA safely and blocks path traversal', async () => {
    const { baseUrl } = await startTestServer({}, { withStatic: true });

    const spa = await fetch(`${baseUrl}/dashboard`);
    expect(spa.status).toBe(200);
    expect(await spa.text()).toContain('Mercadin');

    // Use node:http directly so the client does not normalize %2e%2e before sending.
    const { port } = new URL(baseUrl);
    const traversalStatus = await new Promise<number>((resolve, reject) => {
      const req = http.get(
        { host: '127.0.0.1', port: Number(port), path: '/%2e%2e/%2e%2e/etc/passwd' },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on('error', reject);
    });
    expect(traversalStatus).toBe(400);
  });
});
