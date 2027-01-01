import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import net from 'node:net';

export class HttpError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
  }
}

export function applySecurityHeaders(res: ServerResponse, isHtml: boolean): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');

  if (isHtml) {
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "base-uri 'self'",
        "frame-ancestors 'none'",
        "object-src 'none'",
        "script-src 'self' 'wasm-unsafe-eval'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: blob: https:",
        "connect-src 'self' https: http://127.0.0.1:* http://localhost:*",
      ].join('; '),
    );
  } else {
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  }
}

/**
 * Handles strict allowlist CORS. Returns true if the request was an OPTIONS preflight
 * that has already been answered and should stop processing.
 */
export function handleCors(
  req: IncomingMessage,
  res: ServerResponse,
  allowedOrigins: string[],
): boolean {
  const origin = req.headers.origin;
  const allowSet = new Set(allowedOrigins);

  if (typeof origin === 'string' && origin.length > 0 && allowSet.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Request-Id');
    res.setHeader('Access-Control-Max-Age', '600');
  }

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }

  return false;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
}

interface Bucket {
  count: number;
  prevCount: number;
  windowStartMs: number;
}

export interface RateLimiterOptions {
  maxBuckets?: number;
  cleanupIntervalMs?: number;
}

const DEFAULT_MAX_BUCKETS = 10_000;

export class RateLimiter {
  private readonly windowMs: number;
  private readonly max: number;
  private readonly maxBuckets: number;
  private readonly buckets = new Map<string, Bucket>();
  private lastCleanupAtMs = Date.now();
  private cleanupTimer: NodeJS.Timeout | null = null;

  constructor(windowMs: number, max: number, options: RateLimiterOptions = {}) {
    this.windowMs = windowMs;
    this.max = max;
    this.maxBuckets = Math.max(1, Math.floor(options.maxBuckets ?? DEFAULT_MAX_BUCKETS));

    const cleanupIntervalMs = options.cleanupIntervalMs ?? Math.max(1000, windowMs);
    if (cleanupIntervalMs > 0) {
      this.cleanupTimer = setInterval(() => {
        this.pruneExpired(Date.now());
      }, cleanupIntervalMs);
      this.cleanupTimer.unref();
    }
  }

  get size(): number {
    return this.buckets.size;
  }

  pruneExpired(nowMs = Date.now()): void {
    const expiryCutoff = this.windowMs * 2;
    for (const [entryKey, bucket] of this.buckets) {
      if (nowMs - bucket.windowStartMs >= expiryCutoff) {
        this.buckets.delete(entryKey);
      }
    }
    this.lastCleanupAtMs = nowMs;
  }

  dispose(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    this.buckets.clear();
  }

  check(key: string, nowMs = Date.now()): RateLimitResult {
    // Periodic cleanup prevents stale buckets from piling up during bursts.
    if (nowMs - this.lastCleanupAtMs >= this.windowMs) {
      this.pruneExpired(nowMs);
    }

    const existing = this.buckets.get(key);
    if (!existing) {
      if (this.buckets.size >= this.maxBuckets) {
        if (nowMs - this.lastCleanupAtMs >= 1000) {
          this.pruneExpired(nowMs);
        }
        while (this.buckets.size >= this.maxBuckets) {
          const oldestKey = this.buckets.keys().next().value;
          if (oldestKey === undefined) break;
          this.buckets.delete(oldestKey);
        }
      }
      const resetAtMs = nowMs + this.windowMs;
      this.buckets.set(key, { count: 1, prevCount: 0, windowStartMs: nowMs });
      return {
        allowed: true,
        limit: this.max,
        remaining: Math.max(0, this.max - 1),
        resetAtMs,
      };
    }

    // Advance sliding window state (O(1) weighted sliding-window counter prevents 2x boundary bursts).
    if (nowMs - existing.windowStartMs >= this.windowMs * 2) {
      existing.prevCount = 0;
      existing.count = 0;
      existing.windowStartMs = nowMs;
    } else if (nowMs - existing.windowStartMs >= this.windowMs) {
      existing.prevCount = existing.count;
      existing.count = 0;
      existing.windowStartMs += this.windowMs;
    }

    // Refresh insertion order for LRU eviction.
    this.buckets.delete(key);
    this.buckets.set(key, existing);

    const elapsed = Math.max(0, nowMs - existing.windowStartMs);
    const prevWeight = Math.max(0, 1 - elapsed / this.windowMs);
    const estimatedBefore = existing.prevCount * prevWeight + existing.count;
    const allowed = estimatedBefore + 1 <= this.max + 1e-9;

    if (allowed) {
      existing.count += 1;
    }

    const estimatedAfter = existing.prevCount * prevWeight + existing.count;
    const remaining = Math.max(0, Math.floor(this.max - estimatedAfter + 1e-9));

    let resetAtMs = existing.windowStartMs + this.windowMs;
    if (!allowed && existing.prevCount > 0 && existing.count < this.max) {
      const neededFraction = Math.max(0, 1 - (this.max - existing.count - 1) / existing.prevCount);
      resetAtMs = Math.max(
        nowMs + 1000,
        Math.min(resetAtMs, Math.ceil(existing.windowStartMs + neededFraction * this.windowMs)),
      );
    }

    return {
      allowed,
      limit: this.max,
      remaining,
      resetAtMs,
    };
  }
}

export class DailyQuota {
  private readonly maxPerDay: number;
  private dayKey: string;
  private count = 0;

  constructor(maxPerDay: number) {
    this.maxPerDay = Math.max(1, Math.floor(maxPerDay));
    this.dayKey = new Date().toISOString().slice(0, 10);
  }

  check(nowMs = Date.now()): RateLimitResult {
    const currentDay = new Date(nowMs).toISOString().slice(0, 10);
    if (currentDay !== this.dayKey) {
      this.dayKey = currentDay;
      this.count = 0;
    }
    const nextDay = new Date(`${currentDay}T00:00:00.000Z`);
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    const resetAtMs = nextDay.getTime();

    if (this.count >= this.maxPerDay) {
      return {
        allowed: false,
        limit: this.maxPerDay,
        remaining: 0,
        resetAtMs,
      };
    }

    this.count += 1;
    return {
      allowed: true,
      limit: this.maxPerDay,
      remaining: Math.max(0, this.maxPerDay - this.count),
      resetAtMs,
    };
  }
}

export function getClientIp(
  req: IncomingMessage,
  trustProxy: boolean,
  trustProxyHops = 1,
): string {
  if (trustProxy) {
    const forwarded = req.headers['x-forwarded-for'];
    const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
    if (typeof raw === 'string' && raw.trim().length > 0) {
      const parts = raw
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part.length > 0);
      if (parts.length > 0) {
        const hops = Math.max(1, Math.floor(trustProxyHops));
        const idx = Math.max(0, parts.length - hops);
        const candidate = parts[idx];
        if (candidate && net.isIP(candidate) !== 0) {
          return candidate;
        }
      }
    }
  }
  return req.socket.remoteAddress ?? 'unknown';
}

export async function readJsonBody(
  req: IncomingMessage,
  maxBytes = 1_048_576,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    req.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        req.pause();
        fail(new HttpError(413, 'Request body too large'));
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      if (totalBytes === 0) {
        resolve({});
        return;
      }
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(JSON.parse(text));
      } catch {
        reject(new HttpError(400, 'Invalid JSON body'));
      }
    });

    req.on('error', (err) => {
      fail(new HttpError(400, `Failed to read request body: ${err.message}`));
    });
  });
}

function sha256(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

export function verifySecretString(provided: string, expected: string): boolean {
  if (!expected || !provided) return false;
  return crypto.timingSafeEqual(sha256(provided), sha256(expected));
}

export function verifyBearerToken(
  authHeader: string | string[] | undefined,
  expectedToken: string,
): boolean {
  if (!expectedToken) return false;
  const raw = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  if (typeof raw !== 'string') return false;
  const match = raw.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  const provided = match[1].trim();
  if (!provided) return false;
  // Hash both sides so timingSafeEqual always receives equal-length buffers.
  return crypto.timingSafeEqual(sha256(provided), sha256(expectedToken));
}

const GATE_COOKIE_NAME = '__session';
const HEX_64 = /^[0-9a-f]{64}$/i;

export function createGateSessionCookieValue(
  secret: string,
  ttlSeconds: number,
  nowMs = Date.now(),
): string {
  const expiresAtMs = nowMs + Math.max(1, Math.floor(ttlSeconds)) * 1000;
  const payload = String(expiresAtMs);
  const sig = crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
  return `${payload}.${sig}`;
}

export function verifyGateSessionCookie(
  cookieHeader: string | string[] | undefined,
  secret: string,
  nowMs = Date.now(),
): boolean {
  if (!secret || !cookieHeader) return false;
  const raw = Array.isArray(cookieHeader) ? cookieHeader.join('; ') : cookieHeader;
  const parts = raw.split(';');
  let value: string | null = null;
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const name = part.slice(0, eqIdx).trim();
    if (name === GATE_COOKIE_NAME) {
      value = part.slice(eqIdx + 1).trim();
      break;
    }
  }
  if (!value) return false;
  const dotIdx = value.indexOf('.');
  if (dotIdx <= 0 || dotIdx !== value.lastIndexOf('.')) return false;
  const payload = value.slice(0, dotIdx);
  const sigHex = value.slice(dotIdx + 1);
  if (!/^\d+$/.test(payload) || !HEX_64.test(sigHex)) return false;

  const expiresAtMs = Number(payload);
  if (!Number.isSafeInteger(expiresAtMs) || nowMs >= expiresAtMs) return false;

  const expectedSigHex = crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
  return crypto.timingSafeEqual(
    Buffer.from(sigHex, 'hex'),
    Buffer.from(expectedSigHex, 'hex'),
  );
}

export async function readFormBody(
  req: IncomingMessage,
  maxBytes = 4096,
): Promise<URLSearchParams> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    req.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        req.pause();
        fail(new HttpError(413, 'Request body too large'));
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const text = Buffer.concat(chunks).toString('utf8');
      resolve(new URLSearchParams(text));
    });

    req.on('error', (err) => {
      fail(new HttpError(400, `Failed to read request body: ${err.message}`));
    });
  });
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
