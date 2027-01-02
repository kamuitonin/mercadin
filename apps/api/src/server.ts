import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import {
  AiProviderError,
  AiValidationError,
  extractStockFromImage,
  extractStockFromText,
} from '@mercadin/ai';
import type { AuthService } from '@mercadin/auth';
import type { DbAdapter, MercadinService } from '@mercadin/core';
import { z } from 'zod';
import type { ApiConfig } from './config.js';
import type { Logger } from './logger.js';
import { executeRpcCall, RpcRequestSchema } from './rpc.js';
import {
  applySecurityHeaders,
  createGateSessionCookieValue,
  DailyQuota,
  getClientIp,
  handleCors,
  HttpError,
  RateLimiter,
  readFormBody,
  readJsonBody,
  verifyBearerToken,
  verifyGateSessionCookie,
  verifySecretString,
} from './security.js';
import type { SnapshotStorage } from './storage/index.js';

export const API_VERSION = '0.1.0';

const ListProductsQuerySchema = z.object({
  search: z.string().max(200).optional(),
  favoritesOnly: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => v === 'true' || v === '1'),
  includeDeleted: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => v === 'true' || v === '1'),
});

const CreateProductBodySchema = z.object({
  name: z.string().trim().min(1).max(200),
  priceCents: z.number().int().min(0),
  costCents: z.number().int().min(0).optional(),
  stockMilli: z.number().int().optional(),
  unit: z.enum(['un', 'kg']),
  sku: z.string().trim().max(100).nullable().optional(),
  ean: z.string().trim().max(100).nullable().optional(),
  minStockMilli: z.number().int().min(0).optional(),
  isFavorite: z.boolean().optional(),
  imageUrl: z.string().trim().max(2000).nullable().optional(),
  isTaxable: z.boolean().optional(),
  taxRateBps: z.number().int().min(0).max(100_000).optional(),
});

const AiExtractBodySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('text'),
    text: z.string().trim().min(1).max(20_000),
  }),
  z.object({
    kind: z.literal('image'),
    imageBase64: z.string().trim().min(1).max(6_000_000),
    mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
    extraInstructions: z.string().trim().max(500).optional(),
  }),
]);

const FeatureRequestBodySchema = z.object({
  type: z.enum(['feature', 'bug']).default('feature'),
  title: z.string().trim().min(5).max(120),
  description: z.string().trim().min(10).max(2000),
  category: z.enum(['pos', 'stock', 'cash', 'customers', 'ai', 'other']).default('other'),
  contact: z.string().trim().max(120).optional(),
  appVersion: z.string().trim().max(32).optional(),
  website: z.string().max(0).optional(),
});

const GITHUB_REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export function sanitizeIssueText(input: string): string {
  // Strip ASCII control chars and wrap @mentions in backticks to avoid mention spam.
  return input
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/(^|[\s(])@([a-zA-Z0-9-]+)/g, '$1`@$2`');
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', Buffer.byteLength(payload));
  res.end(payload);
}

function setRateLimitHeaders(
  res: ServerResponse,
  result: { limit: number; remaining: number; resetAtMs: number },
): void {
  res.setHeader('X-RateLimit-Limit', String(result.limit));
  res.setHeader('X-RateLimit-Remaining', String(result.remaining));
  res.setHeader('X-RateLimit-Reset', String(Math.ceil(result.resetAtMs / 1000)));
}

function formatZodError(err: z.ZodError): string {
  return err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
}

function resolveStaticFile(staticRoot: string, pathname: string): string | null {
  if (pathname.includes('\0')) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;

  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const resolved = path.resolve(staticRoot, relative);
  const rootWithSep = staticRoot.endsWith(path.sep) ? staticRoot : `${staticRoot}${path.sep}`;
  if (resolved !== staticRoot && !resolved.startsWith(rootWithSep)) {
    return null;
  }
  return resolved;
}

const GATE_SESSION_TTL_SECONDS = 12 * 60 * 60;

function renderGateLoginHtml(hasError: boolean): string {
  const errorBlock = hasError
    ? '<p class="error" role="alert">Senha incorreta. Tente novamente.</p>'
    : '';
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Mercadin — Acesso Restrito</title>
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      background: #F6F5F1;
      color: #161614;
      font-family: "DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    .card {
      width: 100%;
      max-width: 380px;
      background: #FFFFFF;
      border: 1px solid #E5E3DC;
      border-radius: 12px;
      padding: 28px 24px;
    }
    h1 {
      margin: 0 0 6px;
      font-size: 20px;
      font-weight: 600;
      letter-spacing: -0.01em;
    }
    .subtitle {
      margin: 0 0 20px;
      font-size: 14px;
      color: #5C5B55;
      line-height: 1.4;
    }
    label {
      display: block;
      font-size: 13px;
      font-weight: 500;
      margin-bottom: 6px;
    }
    input[type="password"] {
      width: 100%;
      height: 44px;
      padding: 0 12px;
      border: 1px solid #D4D1C7;
      border-radius: 8px;
      background: #FBFBF9;
      color: #161614;
      font-size: 15px;
      margin-bottom: 14px;
    }
    input[type="password"]:focus {
      outline: 2px solid #161614;
      outline-offset: 1px;
    }
    button {
      width: 100%;
      height: 44px;
      border: 0;
      border-radius: 8px;
      background: #161614;
      color: #F6F5F1;
      font-size: 15px;
      font-weight: 600;
      cursor: pointer;
    }
    button:hover { opacity: 0.92; }
    .error {
      margin: 0 0 14px;
      padding: 10px 12px;
      border-radius: 8px;
      background: #FEF2F2;
      border: 1px solid #FECACA;
      color: #991B1B;
      font-size: 13px;
    }
  </style>
</head>
<body>
  <main class="card">
    <h1>Mercadin</h1>
    <p class="subtitle">Ambiente protegido. Digite a senha da loja para continuar.</p>
    ${errorBlock}
    <form method="POST" action="/auth/login">
      <label for="password">Senha de acesso</label>
      <input id="password" name="password" type="password" autocomplete="current-password" required autofocus />
      <button type="submit">Entrar</button>
    </form>
  </main>
</body>
</html>`;
}

export interface ApiServerOptions {
  config: ApiConfig;
  db: DbAdapter;
  service: MercadinService;
  authService?: AuthService | null;
  storage: SnapshotStorage;
  logger: Logger;
  dbPath?: string;
  fetchImpl?: typeof fetch;
}

export function createApiServer(options: ApiServerOptions): http.Server {
  const { config, db, service, storage, logger } = options;
  const authService = options.authService ?? null;
  const dbPath = options.dbPath ?? config.databasePath;
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const staticRoot = config.staticDir ? path.resolve(config.staticDir) : null;

  const generalLimiter = new RateLimiter(config.rateLimitWindowMs, config.rateLimitMax);
  const healthLimiter = new RateLimiter(config.rateLimitWindowMs, config.rateLimitMax);
  const staticLimiter = new RateLimiter(
    config.rateLimitWindowMs,
    Math.max(config.rateLimitMax, 120),
  );
  const sensitiveLimiter = new RateLimiter(
    config.rateLimitWindowMs,
    config.rateLimitSensitiveMax,
  );
  const snapshotAuthFailLimiter = new RateLimiter(
    config.rateLimitWindowMs,
    config.rateLimitSensitiveMax,
  );
  const snapshotAdminLimiter = new RateLimiter(
    config.rateLimitWindowMs,
    config.rateLimitSensitiveMax,
  );
  const aiLimiter = new RateLimiter(config.rateLimitWindowMs, config.aiRateLimitMax);
  const aiDailyQuota = new DailyQuota(config.aiDailyQuotaMax);
  const featureRequestLimiter = new RateLimiter(
    config.rateLimitWindowMs,
    config.featureRequestRateLimitMax,
  );
  const gateLoginLimiter = new RateLimiter(
    config.rateLimitWindowMs,
    Math.min(config.rateLimitSensitiveMax, 10),
  );
  const rpcLimiter = new RateLimiter(
    config.rateLimitWindowMs,
    Math.max(config.rateLimitMax, 300),
  );
  const gateSecret = config.appAccessPassword
    ? crypto
        .createHash('sha256')
        .update(`mercadin-gate-v1:${config.appAccessPassword}:${config.apiAdminToken ?? ''}`)
        .digest('hex')
    : null;

  const isHttpsRequest = (req: IncomingMessage): boolean => {
    const proto = req.headers['x-forwarded-proto'];
    const raw = Array.isArray(proto) ? proto[0] : proto;
    return config.nodeEnv === 'production' || (typeof raw === 'string' && raw.split(',')[0]?.trim() === 'https');
  };

  const clientIpFor = (req: IncomingMessage): string =>
    getClientIp(req, config.trustProxy, config.trustProxyHops);

  const checkRateLimit = (
    res: ServerResponse,
    limiter: RateLimiter,
    key: string,
  ): boolean => {
    const result = limiter.check(key);
    setRateLimitHeaders(res, result);
    if (!result.allowed) {
      const retryAfter = Math.max(1, Math.ceil((result.resetAtMs - Date.now()) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      sendJson(res, 429, { error: 'Too many requests' });
      return false;
    }
    return true;
  };

  const requireAdminAuth = (req: IncomingMessage, res: ServerResponse, disabledMessage: string): boolean => {
    if (!config.apiAdminToken) {
      sendJson(res, 503, { error: disabledMessage });
      return false;
    }
    if (!verifyBearerToken(req.headers.authorization, config.apiAdminToken)) {
      sendJson(res, 401, { error: 'Unauthorized' });
      return false;
    }
    return true;
  };

  const requireSnapshotAuth = (req: IncomingMessage, res: ServerResponse, clientIp: string): boolean => {
    if (!config.apiAdminToken) {
      if (!checkRateLimit(res, snapshotAuthFailLimiter, `snap-disabled:${clientIp}`)) {
        return false;
      }
      sendJson(res, 503, {
        error: 'Snapshot API disabled (API_ADMIN_TOKEN not configured)',
      });
      return false;
    }
    if (!verifyBearerToken(req.headers.authorization, config.apiAdminToken)) {
      if (!checkRateLimit(res, snapshotAuthFailLimiter, `snap-fail:${clientIp}`)) {
        return false;
      }
      sendJson(res, 401, { error: 'Unauthorized' });
      return false;
    }
    return checkRateLimit(res, snapshotAdminLimiter, 'snap:admin');
  };

  const handleRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const reqStart = Date.now();
    const requestIdHeader = req.headers['x-request-id'];
    const requestId =
      typeof requestIdHeader === 'string' && /^[a-zA-Z0-9._-]{1,64}$/.test(requestIdHeader)
        ? requestIdHeader
        : crypto.randomUUID();
    res.setHeader('X-Request-Id', requestId);

    const method = req.method ?? 'GET';
    const rawUrl = req.url ?? '/';
    const rawPath = rawUrl.split('?')[0] ?? '/';
    const parsedUrl = new URL(rawUrl, 'http://localhost');
    const pathname = parsedUrl.pathname;
    const isApiOrHealth = pathname === '/health' || pathname.startsWith('/api/');

    res.on('finish', () => {
      logger.info('http_request', {
        requestId,
        method,
        path: pathname,
        status: res.statusCode,
        durationMs: Date.now() - reqStart,
      });
    });

    applySecurityHeaders(res, !isApiOrHealth);

    if (handleCors(req, res, config.corsOrigins)) {
      return;
    }

    try {
      // Health check (unauthenticated, rate-limited, lightweight DB ping)
      if (pathname === '/health' && method === 'GET') {
        const clientIp = clientIpFor(req);
        if (!checkRateLimit(res, healthLimiter, `health:${clientIp}`)) {
          return;
        }
        try {
          await db.queryOne<{ ok: number }>('SELECT 1 AS ok');
          sendJson(res, 200, {
            status: 'ok',
            service: '@mercadin/api',
            db: 'ok',
          });
        } catch (err) {
          logger.error('health_check_failed', { error: err });
          sendJson(res, 503, {
            status: 'error',
            service: '@mercadin/api',
            db: 'error',
          });
        }
        return;
      }

      // Optional server-side access gate (stateless HMAC __session cookie, Firebase Hosting compatible)
      if (gateSecret && config.appAccessPassword) {
        res.setHeader('Cache-Control', 'private, no-store');

        if (pathname === '/auth/login' && (method === 'GET' || method === 'HEAD')) {
          const hasError = parsedUrl.searchParams.get('error') === '1';
          const html = renderGateLoginHtml(hasError);
          applySecurityHeaders(res, true);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Content-Length', Buffer.byteLength(html));
          res.end(method === 'HEAD' ? undefined : html);
          return;
        }

        if (pathname === '/auth/login' && method === 'POST') {
          const clientIp = clientIpFor(req);
          if (!checkRateLimit(res, gateLoginLimiter, `gate:${clientIp}`)) {
            return;
          }
          const form = await readFormBody(req, 4096);
          const password = form.get('password') ?? '';
          if (!verifySecretString(password, config.appAccessPassword)) {
            res.statusCode = 303;
            res.setHeader('Location', '/auth/login?error=1');
            res.end();
            return;
          }
          const token = createGateSessionCookieValue(gateSecret, GATE_SESSION_TTL_SECONDS);
          const secureFlag = isHttpsRequest(req) ? '; Secure' : '';
          res.setHeader(
            'Set-Cookie',
            `__session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${GATE_SESSION_TTL_SECONDS}${secureFlag}`,
          );
          res.statusCode = 303;
          res.setHeader('Location', '/');
          res.end();
          return;
        }

        if (pathname === '/auth/logout' && method === 'POST') {
          const secureFlag = isHttpsRequest(req) ? '; Secure' : '';
          res.setHeader(
            'Set-Cookie',
            `__session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureFlag}`,
          );
          res.statusCode = 303;
          res.setHeader('Location', '/auth/login');
          res.end();
          return;
        }

        const hasGateCookie = verifyGateSessionCookie(req.headers.cookie, gateSecret);
        const hasAdminBearer =
          pathname.startsWith('/api/') &&
          Boolean(config.apiAdminToken) &&
          verifyBearerToken(req.headers.authorization, config.apiAdminToken ?? '');

        if (!hasGateCookie && !hasAdminBearer) {
          if (pathname.startsWith('/api/')) {
            sendJson(res, 401, { error: 'Unauthorized' });
            return;
          }
          res.statusCode = 302;
          res.setHeader('Location', '/auth/login');
          res.end();
          return;
        }
      }

      if (pathname.startsWith('/api/')) {
        const clientIp = clientIpFor(req);

        // Snapshot routes use dedicated rate-limit buckets isolated from general/mutation traffic.
        if (pathname === '/api/v1/snapshots' && method === 'GET') {
          if (!requireSnapshotAuth(req, res, clientIp)) return;
          const snapshots = await storage.listSnapshots();
          sendJson(res, 200, { snapshots });
          return;
        }

        if (pathname === '/api/v1/snapshots' && method === 'POST') {
          if (!requireSnapshotAuth(req, res, clientIp)) return;
          if (dbPath === ':memory:') {
            sendJson(res, 400, { error: 'Cannot snapshot an in-memory database' });
            return;
          }
          await db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
          const data = await fs.readFile(dbPath);
          const meta = await storage.saveSnapshot(data, 'manual');
          sendJson(res, 201, { snapshot: meta });
          return;
        }

        // Server RPC runs on its own higher-capacity limiter so normal POS flows are not throttled at 20 req/min.
        if (pathname === '/api/v1/rpc' && method === 'POST') {
          if (!checkRateLimit(res, rpcLimiter, `rpc:${clientIp}`)) {
            return;
          }
          if (!config.serverSyncEnabled) {
            sendJson(res, 503, { error: 'Server sync RPC is disabled' });
            return;
          }
          if (
            config.nodeEnv === 'production' &&
            !config.appAccessPassword &&
            !requireAdminAuth(
              req,
              res,
              'Server RPC requires APP_ACCESS_PASSWORD or API_ADMIN_TOKEN in production',
            )
          ) {
            return;
          }
          const rawBody = await readJsonBody(req, 4_000_000);
          const parsedBody = RpcRequestSchema.safeParse(rawBody);
          if (!parsedBody.success) {
            sendJson(res, 400, { error: formatZodError(parsedBody.error) });
            return;
          }
          try {
            const result = await executeRpcCall({
              scope: parsedBody.data.scope,
              method: parsedBody.data.method,
              args: parsedBody.data.args,
              service,
              authService,
            });
            sendJson(res, 200, { result });
          } catch (err) {
            if (err instanceof HttpError) {
              throw err;
            }
            const errorObj = err instanceof Error ? err : new Error(String(err));
            sendJson(res, 422, { error: errorObj.message, name: errorObj.name });
          }
          return;
        }

        if (!checkRateLimit(res, generalLimiter, `gen:${clientIp}`)) {
          return;
        }

        const isSensitive = method !== 'GET' && method !== 'HEAD';
        if (isSensitive && !checkRateLimit(res, sensitiveLimiter, `sens:${clientIp}`)) {
          return;
        }

        if (pathname === '/api/v1/info' && method === 'GET') {
          sendJson(res, 200, {
            name: '@mercadin/api',
            storageMode: config.serverSyncEnabled ? 'server' : 'local',
            aiProxyEnabled: Boolean(config.geminiApiKey),
            featureRequestsEnabled: Boolean(config.githubIssuesToken && config.githubIssuesRepo),
          });
          return;
        }

        if (pathname === '/api/v1/ai/extract' && method === 'POST') {
          if (!checkRateLimit(res, aiLimiter, `ai:${clientIp}`)) {
            return;
          }
          if (!config.geminiApiKey) {
            sendJson(res, 503, {
              error: 'Server AI proxy is not configured (GEMINI_API_KEY missing). Use BYOK or Ollama.',
            });
            return;
          }
          if (
            config.aiProxyRequireAuth &&
            !requireAdminAuth(req, res, 'AI proxy authentication enabled but API_ADMIN_TOKEN is not configured')
          ) {
            return;
          }
          const rawBody = await readJsonBody(req, 8_000_000);
          const parsedBody = AiExtractBodySchema.safeParse(rawBody);
          if (!parsedBody.success) {
            sendJson(res, 400, { error: formatZodError(parsedBody.error) });
            return;
          }
          const quotaResult = aiDailyQuota.check();
          if (!quotaResult.allowed) {
            const retryAfter = Math.max(1, Math.ceil((quotaResult.resetAtMs - Date.now()) / 1000));
            res.setHeader('Retry-After', String(retryAfter));
            sendJson(res, 429, { error: 'Daily AI proxy quota exceeded' });
            return;
          }
          try {
            const draft =
              parsedBody.data.kind === 'text'
                ? await extractStockFromText({
                    apiKey: config.geminiApiKey,
                    model: config.geminiModel,
                    text: parsedBody.data.text,
                    fetchImpl: fetchFn,
                  })
                : await extractStockFromImage({
                    apiKey: config.geminiApiKey,
                    model: config.geminiModel,
                    imageBase64: parsedBody.data.imageBase64,
                    mimeType: parsedBody.data.mimeType,
                    extraInstructions: parsedBody.data.extraInstructions,
                    fetchImpl: fetchFn,
                  });
            sendJson(res, 200, {
              provider: 'proxy',
              model: config.geminiModel,
              requiresHumanReview: true,
              draft,
            });
          } catch (err) {
            if (err instanceof AiValidationError) {
              sendJson(res, 422, { error: err.message });
              return;
            }
            if (err instanceof AiProviderError) {
              logger.error('ai_proxy_upstream_error', {
                requestId,
                status: err.status ?? null,
              });
              sendJson(res, 502, { error: 'Upstream AI provider error' });
              return;
            }
            throw err;
          }
          return;
        }

        if (pathname === '/api/v1/feature-requests' && method === 'POST') {
          if (!checkRateLimit(res, featureRequestLimiter, `fr:${clientIp}`)) {
            return;
          }
          const rawBody = await readJsonBody(req, 32_768);
          const parsedBody = FeatureRequestBodySchema.safeParse(rawBody);
          if (!parsedBody.success) {
            sendJson(res, 400, { error: formatZodError(parsedBody.error) });
            return;
          }
          if (!config.githubIssuesToken || !config.githubIssuesRepo) {
            sendJson(res, 503, {
              error: 'Feature requests endpoint is not configured on this server.',
            });
            return;
          }
          if (!GITHUB_REPO_PATTERN.test(config.githubIssuesRepo)) {
            logger.error('feature_requests_invalid_repo_config', { requestId });
            sendJson(res, 500, { error: 'Server feature requests repository is misconfigured.' });
            return;
          }

          const isBug = parsedBody.data.type === 'bug';
          const title = sanitizeIssueText(parsedBody.data.title);
          const description = sanitizeIssueText(parsedBody.data.description);
          const contact = parsedBody.data.contact
            ? sanitizeIssueText(parsedBody.data.contact)
            : null;
          const appVersion = parsedBody.data.appVersion
            ? sanitizeIssueText(parsedBody.data.appVersion)
            : 'unknown';

          const markdownBody = [
            `**Tipo:** ${isBug ? 'Bug' : 'Sugestão de melhoria'}`,
            `**Categoria:** ${parsedBody.data.category}`,
            `**Versão do app:** ${appVersion}`,
            contact ? `**Contato (opcional):** ${contact}` : null,
            '',
            '### Descrição',
            description,
            '',
            '---',
            '_Enviado pelo formulário in-app do Mercadin._',
          ]
            .filter((line): line is string => line !== null)
            .join('\n');

          let ghRes: Response;
          try {
            ghRes = await fetchFn(
              `https://api.github.com/repos/${config.githubIssuesRepo}/issues`,
              {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${config.githubIssuesToken}`,
                  Accept: 'application/vnd.github+json',
                  'X-GitHub-Api-Version': '2022-11-28',
                  'User-Agent': 'mercadin-api',
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  title: `${isBug ? '[Bug]' : '[Feature]'} ${title}`,
                  body: markdownBody,
                  labels: isBug ? ['bug', 'triage:pending'] : ['feature-request', 'triage:pending'],
                }),
              },
            );
          } catch {
            logger.error('feature_requests_github_network_error', { requestId });
            sendJson(res, 502, { error: 'Failed to reach GitHub Issues API.' });
            return;
          }

          if (!ghRes.ok) {
            logger.error('feature_requests_github_http_error', {
              requestId,
              status: ghRes.status,
            });
            sendJson(res, 502, { error: 'GitHub Issues API rejected the request.' });
            return;
          }

          const ghData = (await ghRes.json()) as { number?: number; html_url?: string };
          sendJson(res, 201, {
            issueNumber: ghData.number ?? null,
            issueUrl: ghData.html_url ?? null,
          });
          return;
        }

        if (pathname === '/api/v1/products' && method === 'GET') {
          if (
            (config.productsApiRequireAuth || config.nodeEnv === 'production') &&
            !requireAdminAuth(req, res, 'Products API requires API_ADMIN_TOKEN in production')
          ) {
            return;
          }
          const rawQuery = Object.fromEntries(parsedUrl.searchParams.entries());
          const parsedQuery = ListProductsQuerySchema.safeParse(rawQuery);
          if (!parsedQuery.success) {
            sendJson(res, 400, { error: formatZodError(parsedQuery.error) });
            return;
          }
          const products = await service.listProducts({
            search: parsedQuery.data.search,
            favoritesOnly: parsedQuery.data.favoritesOnly,
            includeDeleted: parsedQuery.data.includeDeleted,
          });
          sendJson(res, 200, { products });
          return;
        }

        if (pathname === '/api/v1/products' && method === 'POST') {
          if (
            (config.productsApiRequireAuth || config.nodeEnv === 'production') &&
            !requireAdminAuth(req, res, 'Products API requires API_ADMIN_TOKEN in production')
          ) {
            return;
          }
          const rawBody = await readJsonBody(req);
          const parsedBody = CreateProductBodySchema.safeParse(rawBody);
          if (!parsedBody.success) {
            sendJson(res, 400, { error: formatZodError(parsedBody.error) });
            return;
          }
          const product = await service.createProduct(parsedBody.data);
          sendJson(res, 201, { product });
          return;
        }

        sendJson(res, 404, { error: 'Not found' });
        return;
      }

      // Optional static SPA serving
      if (staticRoot && (method === 'GET' || method === 'HEAD')) {
        const clientIp = clientIpFor(req);
        if (!checkRateLimit(res, staticLimiter, `static:${clientIp}`)) {
          return;
        }
        const candidate = resolveStaticFile(staticRoot, rawPath);
        if (!candidate) {
          sendJson(res, 400, { error: 'Invalid path' });
          return;
        }

        let filePath = candidate;
        let isSpaFallback = false;
        try {
          const stat = await fs.lstat(filePath);
          if (stat.isSymbolicLink() || !stat.isFile()) {
            filePath = path.join(staticRoot, 'index.html');
            isSpaFallback = true;
          }
        } catch {
          filePath = path.join(staticRoot, 'index.html');
          isSpaFallback = true;
        }

        try {
          const realRoot = await fs.realpath(staticRoot);
          const realFile = await fs.realpath(filePath);
          const rootWithSep = realRoot.endsWith(path.sep) ? realRoot : `${realRoot}${path.sep}`;
          if (!realFile.startsWith(rootWithSep)) {
            sendJson(res, 400, { error: 'Invalid path' });
            return;
          }
          const content = await fs.readFile(realFile);
          const ext = path.extname(filePath).toLowerCase();
          const isHtml = isSpaFallback || ext === '.html';
          applySecurityHeaders(res, isHtml);
          res.statusCode = 200;
          res.setHeader('Content-Type', MIME_TYPES[ext] ?? 'application/octet-stream');
          res.setHeader('Content-Length', content.length);
          res.end(method === 'HEAD' ? undefined : content);
          return;
        } catch {
          sendJson(res, 404, { error: 'Not found' });
          return;
        }
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      if (err instanceof HttpError) {
        if (err.statusCode === 413) {
          res.setHeader('Connection', 'close');
        }
        sendJson(res, err.statusCode, { error: err.message });
        return;
      }
      logger.error('unhandled_request_error', {
        requestId,
        method,
        path: pathname,
        error: err,
      });
      sendJson(res, 500, { error: 'Internal server error' });
    }
  };

  const server = http.createServer((req, res) => {
    void handleRequest(req, res);
  });

  server.on('close', () => {
    generalLimiter.dispose();
    healthLimiter.dispose();
    staticLimiter.dispose();
    sensitiveLimiter.dispose();
    snapshotAuthFailLimiter.dispose();
    snapshotAdminLimiter.dispose();
    aiLimiter.dispose();
    featureRequestLimiter.dispose();
    gateLoginLimiter.dispose();
    rpcLimiter.dispose();
  });

  return server;
}
