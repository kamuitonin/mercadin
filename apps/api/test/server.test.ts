import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createAuthService, runAuthMigrations } from '@mercadin/auth';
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
  options: { useFileDb?: boolean; withStatic?: boolean; fetchImpl?: typeof fetch } = {},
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
  await runAuthMigrations(db);
  const service = createMercadinService(db);
  const authService = createAuthService(db);

  const config: ApiConfig = {
    ...loadConfig({}),
    staticDir,
    ...overrides,
  };
  const logger = createLogger('error', { write: () => {} });
  const storage = new LocalDiskSnapshotStorage(snapDir);

  const server = createApiServer({
    config,
    db,
    service,
    authService,
    storage,
    logger,
    dbPath,
    fetchImpl: options.fetchImpl,
  });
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

  it('proxies AI extraction when configured, fails closed when unset, and rate limits', async () => {
    const unconfigured = await startTestServer({ geminiApiKey: null });
    const infoClosed = (await (await fetch(`${unconfigured.baseUrl}/api/v1/info`)).json()) as {
      aiProxyEnabled: boolean;
    };
    expect(infoClosed.aiProxyEnabled).toBe(false);
    expect(
      (
        await fetch(`${unconfigured.baseUrl}/api/v1/ai/extract`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind: 'text', text: '2x Leite 1L' }),
        })
      ).status,
    ).toBe(503);

    const fakeDraft = {
      supplierName: 'Distribuidora Teste',
      documentDate: null,
      rawNotes: null,
      items: [
        {
          rawName: 'Leite 1L',
          ean: null,
          unit: 'un',
          quantity: 2,
          packageCount: null,
          unitsPerPackage: null,
          unitCostCents: 450,
          totalCostCents: 900,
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

    const configured = await startTestServer(
      { geminiApiKey: 'test-gemini-key-123', geminiModel: 'gemini-2.5-flash-lite', aiRateLimitMax: 1 },
      { fetchImpl: mockFetch },
    );

    const bad = await fetch(`${configured.baseUrl}/api/v1/ai/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'text', text: '' }),
    });
    expect(bad.status).toBe(400);

    const ok = await fetch(`${configured.baseUrl}/api/v1/ai/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'text', text: '2x Leite 1L R$ 4,50' }),
    });
    expect(ok.status).toBe(429);

    const configuredAllow2 = await startTestServer(
      { geminiApiKey: 'test-gemini-key-123', geminiModel: 'gemini-2.5-flash-lite', aiRateLimitMax: 2 },
      { fetchImpl: mockFetch },
    );
    const success = await fetch(`${configuredAllow2.baseUrl}/api/v1/ai/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'text', text: '2x Leite 1L R$ 4,50' }),
    });
    expect(success.status).toBe(200);
    const body = (await success.json()) as {
      provider: string;
      model: string;
      requiresHumanReview: boolean;
      draft: { items: Array<{ rawName: string }> };
    };
    expect(body.provider).toBe('proxy');
    expect(body.model).toBe('gemini-2.5-flash-lite');
    expect(body.requiresHumanReview).toBe(true);
    expect(body.draft.items[0]?.rawName).toBe('Leite 1L');
  });

  it('creates sanitized GitHub issues for feature requests and enforces rate limits', async () => {
    const closed = await startTestServer({ githubIssuesToken: null, githubIssuesRepo: null });
    expect(
      (
        await fetch(`${closed.baseUrl}/api/v1/feature-requests`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: 'Filtro por categoria',
            description: 'Gostaria de filtrar produtos por categoria no PDV.',
            category: 'pos',
          }),
        })
      ).status,
    ).toBe(503);

    let capturedTitle = '';
    let capturedBodyText = '';
    let capturedLabels: string[] = [];
    const mockFetch: typeof fetch = async (_url, init) => {
      const payload = JSON.parse(String(init?.body ?? '{}')) as {
        title: string;
        body: string;
        labels: string[];
      };
      capturedTitle = payload.title;
      capturedBodyText = payload.body;
      capturedLabels = payload.labels;
      return new Response(
        JSON.stringify({ number: 42, html_url: 'https://github.com/owner/repo/issues/42' }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const open = await startTestServer(
      {
        githubIssuesToken: 'test-github-token-123',
        githubIssuesRepo: 'owner/repo',
        featureRequestRateLimitMax: 2,
      },
      { fetchImpl: mockFetch },
    );

    const invalid = await fetch(`${open.baseUrl}/api/v1/feature-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Bot test',
        description: 'Should be rejected by honeypot field check.',
        website: 'https://spam.example',
      }),
    });
    expect(invalid.status).toBe(400);

    const created = await fetch(`${open.baseUrl}/api/v1/feature-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Modo atalho @admin\u0007',
        description: 'Pedir ajuda para @everyone abrir o caixa rapido.',
        category: 'cash',
        appVersion: '0.1.0',
      }),
    });
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as { issueNumber: number; issueUrl: string };
    expect(createdBody.issueNumber).toBe(42);
    expect(capturedTitle).toBe('[Feature] Modo atalho `@admin`');
    expect(capturedLabels).toEqual(['feature-request', 'triage:pending']);
    expect(capturedBodyText).toContain('`@everyone`');
    expect(capturedBodyText).not.toContain('\u0007');

    const limited = await fetch(`${open.baseUrl}/api/v1/feature-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Outra sugestao valida',
        description: 'Descricao com mais de dez caracteres para teste.',
      }),
    });
    expect(limited.status).toBe(429);

    const bugServer = await startTestServer(
      {
        githubIssuesToken: 'test-github-token-123',
        githubIssuesRepo: 'owner/repo',
        featureRequestRateLimitMax: 2,
      },
      { fetchImpl: mockFetch },
    );

    const bugCreated = await fetch(`${bugServer.baseUrl}/api/v1/feature-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'bug',
        title: 'Erro ao finalizar venda',
        description: 'Ao confirmar o pagamento no Pix, a tela nao fecha.',
        category: 'pos',
        appVersion: '0.1.0',
      }),
    });
    expect(bugCreated.status).toBe(201);
    expect(capturedTitle).toBe('[Bug] Erro ao finalizar venda');
    expect(capturedLabels).toEqual(['bug', 'triage:pending']);
    expect(capturedBodyText).toContain('**Tipo:** Bug');
  });

  it('requires API_ADMIN_TOKEN on /api/v1/products when in production or enabled by flag', async () => {
    const prodNoToken = await startTestServer({ nodeEnv: 'production', apiAdminToken: null });
    expect((await fetch(`${prodNoToken.baseUrl}/api/v1/products`)).status).toBe(503);

    const flagged = await startTestServer({
      productsApiRequireAuth: true,
      apiAdminToken: 'prod-token-xyz',
    });
    expect((await fetch(`${flagged.baseUrl}/api/v1/products`)).status).toBe(401);
    expect(
      (
        await fetch(`${flagged.baseUrl}/api/v1/products`, {
          headers: { Authorization: 'Bearer wrong' },
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await fetch(`${flagged.baseUrl}/api/v1/products`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Arroz', priceCents: 1000, unit: 'un' }),
        })
      ).status,
    ).toBe(401);

    const okCreate = await fetch(`${flagged.baseUrl}/api/v1/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer prod-token-xyz',
      },
      body: JSON.stringify({ name: 'Arroz', priceCents: 1000, unit: 'un' }),
    });
    expect(okCreate.status).toBe(201);

    const okList = await fetch(`${flagged.baseUrl}/api/v1/products`, {
      headers: { Authorization: 'Bearer prod-token-xyz' },
    });
    expect(okList.status).toBe(200);
  });

  it('enforces optional APP_ACCESS_PASSWORD gate with __session cookie', async () => {
    const { baseUrl } = await startTestServer(
      {
        appAccessPassword: 'store-secret-password',
        apiAdminToken: 'admin-bearer-token',
      },
      { withStatic: true },
    );

    // Health check stays unauthenticated for Cloud Run probes.
    expect((await fetch(`${baseUrl}/health`)).status).toBe(200);

    // Browser navigation redirects to /auth/login and disables caching.
    const gatedPage = await fetch(`${baseUrl}/`, { redirect: 'manual' });
    expect(gatedPage.status).toBe(302);
    expect(gatedPage.headers.get('location')).toBe('/auth/login');
    expect(gatedPage.headers.get('cache-control')).toBe('private, no-store');

    // Login page renders clean HTML form.
    const loginPage = await fetch(`${baseUrl}/auth/login`);
    expect(loginPage.status).toBe(200);
    expect(await loginPage.text()).toContain('action="/auth/login"');

    // Unauthenticated API calls return 401; admin Bearer still works.
    expect((await fetch(`${baseUrl}/api/v1/info`)).status).toBe(401);
    expect(
      (
        await fetch(`${baseUrl}/api/v1/info`, {
          headers: { Authorization: 'Bearer admin-bearer-token' },
        })
      ).status,
    ).toBe(200);

    // Wrong password redirects back with ?error=1.
    const badLogin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'password=wrong-password',
    });
    expect(badLogin.status).toBe(303);
    expect(badLogin.headers.get('location')).toBe('/auth/login?error=1');

    // Correct password sets HttpOnly __session cookie and redirects to /.
    const okLogin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'password=store-secret-password',
    });
    expect(okLogin.status).toBe(303);
    expect(okLogin.headers.get('location')).toBe('/');
    const setCookie = okLogin.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('__session=');
    expect(setCookie).toContain('HttpOnly');

    const cookiePair = setCookie.split(';')[0] ?? '';

    // Authenticated requests can access SPA and API.
    const authedPage = await fetch(`${baseUrl}/`, { headers: { Cookie: cookiePair } });
    expect(authedPage.status).toBe(200);
    expect(await authedPage.text()).toContain('Mercadin');

    const authedInfo = await fetch(`${baseUrl}/api/v1/info`, { headers: { Cookie: cookiePair } });
    expect(authedInfo.status).toBe(200);

    // Logout clears cookie.
    const logout = await fetch(`${baseUrl}/auth/logout`, {
      method: 'POST',
      redirect: 'manual',
      headers: { Cookie: cookiePair },
    });
    expect(logout.status).toBe(303);
    expect(logout.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('supports opt-in multi-device server RPC with strict allowlist and production auth', async () => {
    const disabled = await startTestServer({ serverSyncEnabled: false });
    const infoDisabled = (await (await fetch(`${disabled.baseUrl}/api/v1/info`)).json()) as {
      storageMode: string;
    };
    expect(infoDisabled.storageMode).toBe('local');
    expect(
      (
        await fetch(`${disabled.baseUrl}/api/v1/rpc`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ scope: 'core', method: 'listProducts', args: [] }),
        })
      ).status,
    ).toBe(503);

    // Production without APP_ACCESS_PASSWORD or API_ADMIN_TOKEN fails closed.
    const prodClosed = await startTestServer({
      nodeEnv: 'production',
      appAccessPassword: null,
      apiAdminToken: null,
    });
    expect(
      (
        await fetch(`${prodClosed.baseUrl}/api/v1/rpc`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ scope: 'core', method: 'listProducts', args: [] }),
        })
      ).status,
    ).toBe(503);

    // Server mode with APP_ACCESS_PASSWORD gate works seamlessly via __session cookie.
    const gated = await startTestServer({
      nodeEnv: 'production',
      appAccessPassword: 'pilot-password',
      apiAdminToken: 'admin-token',
    });

    // Unauthenticated RPC denied.
    expect(
      (
        await fetch(`${gated.baseUrl}/api/v1/rpc`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ scope: 'core', method: 'listProducts', args: [] }),
        })
      ).status,
    ).toBe(401);

    const loginRes = await fetch(`${gated.baseUrl}/auth/login`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'password=pilot-password',
    });
    const cookiePair = (loginRes.headers.get('set-cookie') ?? '').split(';')[0] ?? '';

    const rpc = async (scope: 'core' | 'auth', method: string, args: unknown[] = []) =>
      fetch(`${gated.baseUrl}/api/v1/rpc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookiePair },
        body: JSON.stringify({ scope, method, args }),
      });

    // Info advertises server storage mode.
    const info = (await (
      await fetch(`${gated.baseUrl}/api/v1/info`, { headers: { Cookie: cookiePair } })
    ).json()) as { storageMode: string };
    expect(info.storageMode).toBe('server');

    // Rejects unknown / prototype methods.
    expect((await rpc('core', 'constructor', [])).status).toBe(400);
    expect((await rpc('core', '__proto__', [])).status).toBe(400);
    expect((await rpc('auth', 'nonExistentMethod', [])).status).toBe(400);

    // Core RPC: create and list products on shared server DB.
    const createRes = await rpc('core', 'createProduct', [
      { name: 'Leite RPC 1L', priceCents: 650, unit: 'un' },
    ]);
    expect(createRes.status).toBe(200);
    const listRes = await rpc('core', 'listProducts', []);
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { result: Array<{ name: string }> };
    expect(listBody.result.map((p) => p.name)).toContain('Leite RPC 1L');

    // Auth RPC: enable auth and log in with password across devices.
    const cfgBefore = (await (await rpc('auth', 'getAuthConfig')).json()) as {
      result: { enabled: boolean };
    };
    expect(cfgBefore.result.enabled).toBe(false);

    const enableRes = await rpc('auth', 'enableAuth', [
      { username: 'owner', displayName: 'Dono', password: 'StrongPassword123!' },
    ]);
    expect(enableRes.status).toBe(200);

    const loginOk = await rpc('auth', 'loginWithPassword', ['owner', 'StrongPassword123!']);
    expect(loginOk.status).toBe(200);

    const loginBad = await rpc('auth', 'loginWithPassword', ['owner', 'WrongPassword!']);
    expect(loginBad.status).toBe(422);
  });
});
