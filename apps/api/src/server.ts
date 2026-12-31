import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import type { DbAdapter, MercadinService } from '@mercadin/core';
import { z } from 'zod';
import type { ApiConfig } from './config.js';
import type { Logger } from './logger.js';
import {
  applySecurityHeaders,
  getClientIp,
  handleCors,
  HttpError,
  RateLimiter,
  readJsonBody,
  verifyBearerToken,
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

export interface ApiServerOptions {
  config: ApiConfig;
  db: DbAdapter;
  service: MercadinService;
  storage: SnapshotStorage;
  logger: Logger;
  dbPath?: string;
}

export function createApiServer(options: ApiServerOptions): http.Server {
  const { config, db, service, storage, logger } = options;
  const dbPath = options.dbPath ?? config.databasePath;
  const startedAt = Date.now();
  const staticRoot = config.staticDir ? path.resolve(config.staticDir) : null;

  const generalLimiter = new RateLimiter(config.rateLimitWindowMs, config.rateLimitMax);
  const sensitiveLimiter = new RateLimiter(
    config.rateLimitWindowMs,
    config.rateLimitSensitiveMax,
  );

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

  const requireSnapshotAuth = (req: IncomingMessage, res: ServerResponse): boolean => {
    if (!config.apiAdminToken) {
      sendJson(res, 503, {
        error: 'Snapshot API disabled (API_ADMIN_TOKEN not configured)',
      });
      return false;
    }
    if (!verifyBearerToken(req.headers.authorization, config.apiAdminToken)) {
      sendJson(res, 401, { error: 'Unauthorized' });
      return false;
    }
    return true;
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
    const parsedUrl = new URL(rawUrl, `http://${req.headers.host ?? 'localhost'}`);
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
      // Health check (unauthenticated, lightweight DB ping)
      if (pathname === '/health' && method === 'GET') {
        try {
          await db.queryOne<{ ok: number }>('SELECT 1 AS ok');
          sendJson(res, 200, {
            status: 'ok',
            service: '@mercadin/api',
            version: API_VERSION,
            db: 'ok',
            storage: storage.name,
            uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
          });
        } catch (err) {
          logger.error('health_check_failed', { error: err });
          sendJson(res, 503, {
            status: 'error',
            service: '@mercadin/api',
            version: API_VERSION,
            db: 'error',
            storage: storage.name,
          });
        }
        return;
      }

      if (pathname.startsWith('/api/')) {
        const clientIp = getClientIp(req, config.trustProxy);
        if (!checkRateLimit(res, generalLimiter, `gen:${clientIp}`)) {
          return;
        }

        const isSensitive =
          pathname === '/api/v1/snapshots' ||
          (method !== 'GET' && method !== 'HEAD');
        if (isSensitive && !checkRateLimit(res, sensitiveLimiter, `sens:${clientIp}`)) {
          return;
        }

        if (pathname === '/api/v1/info' && method === 'GET') {
          sendJson(res, 200, {
            name: '@mercadin/api',
            version: API_VERSION,
            storage: storage.name,
            authProtectedSnapshots: Boolean(config.apiAdminToken),
          });
          return;
        }

        if (pathname === '/api/v1/products' && method === 'GET') {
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

        if (pathname === '/api/v1/snapshots' && method === 'GET') {
          if (!requireSnapshotAuth(req, res)) return;
          const snapshots = await storage.listSnapshots();
          sendJson(res, 200, { snapshots });
          return;
        }

        if (pathname === '/api/v1/snapshots' && method === 'POST') {
          if (!requireSnapshotAuth(req, res)) return;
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

        sendJson(res, 404, { error: 'Not found' });
        return;
      }

      // Optional static SPA serving
      if (staticRoot && (method === 'GET' || method === 'HEAD')) {
        const candidate = resolveStaticFile(staticRoot, rawPath);
        if (!candidate) {
          sendJson(res, 400, { error: 'Invalid path' });
          return;
        }

        let filePath = candidate;
        let isSpaFallback = false;
        try {
          const stat = await fs.stat(filePath);
          if (!stat.isFile()) {
            filePath = path.join(staticRoot, 'index.html');
            isSpaFallback = true;
          }
        } catch {
          filePath = path.join(staticRoot, 'index.html');
          isSpaFallback = true;
        }

        try {
          const content = await fs.readFile(filePath);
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

  return http.createServer((req, res) => {
    void handleRequest(req, res);
  });
}
