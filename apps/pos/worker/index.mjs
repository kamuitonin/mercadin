const COOKIE_NAME = 'mercadin_gate';
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days
const SESSION_TOKEN_PREFIX = 'v2';

// Brute-force protection (per-IP, bounded memory).
// For multi-isolate global persistence, bind a Cloudflare KV namespace as env.ACCESS_RATE_LIMIT.
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = 5;
const RATE_LIMIT_LOCKOUT_MS = 15 * 60 * 1000;
const MAX_TRACKED_IPS = 5000;
const MAX_REVOKED_TOKENS = 10_000;

const failedAttemptsByIp = new Map();
const revokedSessionHashes = new Map();

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};

const GATE_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";

const encoder = new TextEncoder();

function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function randomHex(byteLength) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return bytesToHex(new Uint8Array(digest));
}

function constantTimeEqual(a, b) {
  const bytesA = encoder.encode(a);
  const bytesB = encoder.encode(b);
  const maxLen = Math.max(bytesA.length, bytesB.length);
  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < maxLen; i += 1) {
    const ba = i < bytesA.length ? bytesA[i] : 0;
    const bb = i < bytesB.length ? bytesB[i] : 0;
    diff |= ba ^ bb;
  }
  return diff === 0;
}

async function signSessionPayload(secret, payload) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  return bytesToHex(new Uint8Array(signature));
}

/**
 * Generates a fresh unique signed session cookie token on every successful login
 * to prevent session fixation: v2.<randomNonce>.<expiresAtEpochSec>.<hmacHex>
 */
async function createSessionToken(secret, nowMs = Date.now()) {
  const nonce = randomHex(32);
  const expiresAt = Math.floor(nowMs / 1000) + COOKIE_MAX_AGE_SECONDS;
  const payload = `${SESSION_TOKEN_PREFIX}.${nonce}.${expiresAt}`;
  const sig = await signSessionPayload(secret, payload);
  return { token: `${payload}.${sig}`, nonce, expiresAt };
}

async function verifySessionToken(secret, token, nowMs = Date.now()) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 4) return null;
  const [prefix, nonce, expiresAtStr, sig] = parts;
  if (prefix !== SESSION_TOKEN_PREFIX) return null;
  if (!/^[0-9a-f]{64}$/.test(nonce)) return null;
  if (!/^\d+$/.test(expiresAtStr)) return null;
  if (!/^[0-9a-f]{64}$/.test(sig)) return null;

  const expiresAt = Number(expiresAtStr);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Math.floor(nowMs / 1000)) {
    return null;
  }

  const payload = `${prefix}.${nonce}.${expiresAtStr}`;
  const expectedSig = await signSessionPayload(secret, payload);
  if (!constantTimeEqual(sig, expectedSig)) return null;
  return { nonce, expiresAt };
}

function getClientIp(request) {
  return (
    request.headers.get('CF-Connecting-IP')?.trim() ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

function pruneMap(map, nowMs, maxSize, isExpired) {
  if (map.size < maxSize) return;
  for (const [k, v] of map.entries()) {
    if (isExpired(v, nowMs)) map.delete(k);
  }
  while (map.size >= maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

async function checkRateLimit(ip, env, nowMs = Date.now()) {
  if (env.ACCESS_RATE_LIMIT && typeof env.ACCESS_RATE_LIMIT.get === 'function') {
    const raw = await env.ACCESS_RATE_LIMIT.get(`rl:${ip}`, { type: 'json' });
    if (raw && raw.lockUntil > nowMs) {
      return { blocked: true, retryAfterSec: Math.ceil((raw.lockUntil - nowMs) / 1000) };
    }
    return { blocked: false };
  }
  const entry = failedAttemptsByIp.get(ip);
  if (!entry) return { blocked: false };
  if (entry.lockUntil > nowMs) {
    return { blocked: true, retryAfterSec: Math.ceil((entry.lockUntil - nowMs) / 1000) };
  }
  if (nowMs - entry.windowStart > RATE_LIMIT_WINDOW_MS) {
    failedAttemptsByIp.delete(ip);
  }
  return { blocked: false };
}

async function recordFailedAttempt(ip, env, nowMs = Date.now()) {
  let entry = null;
  if (env.ACCESS_RATE_LIMIT && typeof env.ACCESS_RATE_LIMIT.get === 'function') {
    entry = await env.ACCESS_RATE_LIMIT.get(`rl:${ip}`, { type: 'json' });
  } else {
    pruneMap(
      failedAttemptsByIp,
      nowMs,
      MAX_TRACKED_IPS,
      (v, t) => v.lockUntil <= t && t - v.windowStart > RATE_LIMIT_WINDOW_MS,
    );
    entry = failedAttemptsByIp.get(ip) ?? null;
  }

  if (!entry || nowMs - entry.windowStart > RATE_LIMIT_WINDOW_MS) {
    entry = { count: 1, windowStart: nowMs, lockUntil: 0 };
  } else {
    entry.count += 1;
  }
  if (entry.count >= RATE_LIMIT_MAX_ATTEMPTS) {
    entry.lockUntil = nowMs + RATE_LIMIT_LOCKOUT_MS;
  }

  if (env.ACCESS_RATE_LIMIT && typeof env.ACCESS_RATE_LIMIT.put === 'function') {
    const ttl = Math.ceil((RATE_LIMIT_LOCKOUT_MS + RATE_LIMIT_WINDOW_MS) / 1000);
    await env.ACCESS_RATE_LIMIT.put(`rl:${ip}`, JSON.stringify(entry), { expirationTtl: ttl });
  } else {
    failedAttemptsByIp.set(ip, entry);
  }
}

async function clearRateLimit(ip, env) {
  if (env.ACCESS_RATE_LIMIT && typeof env.ACCESS_RATE_LIMIT.delete === 'function') {
    await env.ACCESS_RATE_LIMIT.delete(`rl:${ip}`);
  } else {
    failedAttemptsByIp.delete(ip);
  }
}

async function storeSession(session, env) {
  if (env.ACCESS_SESSIONS && typeof env.ACCESS_SESSIONS.put === 'function') {
    await env.ACCESS_SESSIONS.put(`sess:${session.nonce}`, String(session.expiresAt), {
      expirationTtl: COOKIE_MAX_AGE_SECONDS,
    });
  }
}

async function isSessionValid(session, token, env, nowMs = Date.now()) {
  const tokenHash = await sha256Hex(token);
  const revokedUntil = revokedSessionHashes.get(tokenHash);
  if (revokedUntil && revokedUntil > nowMs) {
    return false;
  }
  if (env.ACCESS_SESSIONS && typeof env.ACCESS_SESSIONS.get === 'function') {
    const stored = await env.ACCESS_SESSIONS.get(`sess:${session.nonce}`);
    return stored !== null;
  }
  return true;
}

async function revokeSession(secret, token, env, nowMs = Date.now()) {
  if (!token) return;
  const tokenHash = await sha256Hex(token);
  pruneMap(revokedSessionHashes, nowMs, MAX_REVOKED_TOKENS, (exp, t) => exp <= t);
  const verified = await verifySessionToken(secret, token, nowMs);
  const expiresMs = verified ? verified.expiresAt * 1000 : nowMs + COOKIE_MAX_AGE_SECONDS * 1000;
  revokedSessionHashes.set(tokenHash, expiresMs);

  if (verified && env.ACCESS_SESSIONS && typeof env.ACCESS_SESSIONS.delete === 'function') {
    await env.ACCESS_SESSIONS.delete(`sess:${verified.nonce}`);
  }
}

function withSecurityHeaders(response) {
  const next = new Response(response.body, response);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (!next.headers.has(k)) {
      next.headers.set(k, v);
    }
  }
  return next;
}

function readCookie(cookieHeader, name) {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIndex = part.indexOf('=');
    if (eqIndex < 0) continue;
    const key = part.slice(0, eqIndex).trim();
    if (key === name) {
      return part.slice(eqIndex + 1).trim();
    }
  }
  return null;
}

function buildCookieHeader(value, maxAge) {
  return `${COOKIE_NAME}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

function escapeHtml(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderGatePage(errorMessage) {
  const errorBlock = errorMessage
    ? `<div class="error" role="alert">${escapeHtml(errorMessage)}</div>`
    : '';

  return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#161614" />
    <title>Mercadin — Acesso Restrito</title>
    <style>
      *, *::before, *::after { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        min-height: 100%;
        background: #F6F5F1;
        color: #181816;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
        -webkit-font-smoothing: antialiased;
      }
      body {
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 24px;
      }
      .card {
        width: 100%;
        max-width: 400px;
        background: #FFFFFF;
        border: 1px solid #E5E3DC;
        border-radius: 16px;
        padding: 32px 28px;
        box-shadow: 0 12px 32px -18px rgba(22, 22, 20, 0.25);
      }
      .brand {
        display: flex;
        align-items: center;
        gap: 12px;
        margin-bottom: 20px;
      }
      .badge {
        width: 44px;
        height: 44px;
        border-radius: 10px;
        background: #161614;
        color: #FFFFFF;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      h1 {
        margin: 0;
        font-size: 20px;
        font-weight: 700;
        letter-spacing: -0.02em;
      }
      .subtitle {
        margin: 2px 0 0;
        font-size: 12px;
        font-weight: 600;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: #0F766E;
      }
      .desc {
        margin: 0 0 20px;
        font-size: 14px;
        line-height: 1.5;
        color: #57534E;
      }
      .error {
        margin: 0 0 16px;
        padding: 10px 12px;
        border-radius: 8px;
        border: 1px solid #FECACA;
        background: #FEF2F2;
        color: #B91C1C;
        font-size: 13px;
        font-weight: 500;
      }
      label {
        display: block;
        margin-bottom: 6px;
        font-size: 12px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: #57534E;
      }
      input[type="password"] {
        width: 100%;
        padding: 12px 14px;
        font-size: 16px;
        border: 1px solid #D6D3CD;
        border-radius: 10px;
        background: #FAF9F6;
        color: #181816;
        outline: none;
        transition: border-color 120ms ease, box-shadow 120ms ease;
      }
      input[type="password"]:focus {
        border-color: #0F766E;
        background: #FFFFFF;
        box-shadow: 0 0 0 3px rgba(15, 118, 110, 0.14);
      }
      button {
        margin-top: 16px;
        width: 100%;
        padding: 13px 16px;
        border: 0;
        border-radius: 10px;
        background: #0F766E;
        color: #FFFFFF;
        font-size: 15px;
        font-weight: 600;
        cursor: pointer;
        transition: background 120ms ease;
      }
      button:hover { background: #115E59; }
      button:active { background: #134E4A; }
      .hint {
        margin: 18px 0 0;
        text-align: center;
        font-size: 12px;
        color: #78716C;
      }
    </style>
  </head>
  <body>
    <main class="card">
      <div class="brand">
        <div class="badge" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
            <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
          </svg>
        </div>
        <div>
          <h1>Mercadin</h1>
          <p class="subtitle">Acesso Restrito</p>
        </div>
      </div>
      <p class="desc">
        Digite o código de acesso para entrar no ambiente de testes do Mercadin.
      </p>
      ${errorBlock}
      <form method="POST" action="/__access">
        <label for="code">Código de acesso</label>
        <input
          id="code"
          name="code"
          type="password"
          autocomplete="current-password"
          placeholder="••••••••"
          required
          autofocus
        />
        <button type="submit">Entrar</button>
      </form>
      <p class="hint">
        O acesso permanece salvo neste navegador por 30 dias.
      </p>
    </main>
  </body>
</html>`;
}

function htmlResponse(html, status, extraHeaders = {}) {
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': GATE_CSP,
      ...SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

export default {
  async fetch(request, env) {
    const secret = env.ACCESS_CODE?.trim();
    if (!secret) {
      return new Response('Access gate is not configured (missing ACCESS_CODE secret).', {
        status: 503,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
          ...SECURITY_HEADERS,
        },
      });
    }

    const url = new URL(request.url);

    // POST-only logout to prevent CSRF logout via GET
    if (url.pathname === '/__access/logout' && request.method === 'POST') {
      const existingToken = readCookie(request.headers.get('Cookie'), COOKIE_NAME);
      await revokeSession(secret, existingToken, env);
      return new Response(null, {
        status: 303,
        headers: {
          Location: '/',
          'Set-Cookie': buildCookieHeader('', 0),
          'Cache-Control': 'no-store',
          ...SECURITY_HEADERS,
        },
      });
    }
    if (url.pathname === '/__access/logout') {
      return new Response('Method Not Allowed', {
        status: 405,
        headers: {
          Allow: 'POST',
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
          ...SECURITY_HEADERS,
        },
      });
    }

    if (url.pathname === '/__access' && request.method === 'POST') {
      const ip = getClientIp(request);
      const limit = await checkRateLimit(ip, env);
      if (limit.blocked) {
        return htmlResponse(
          renderGatePage('Muitas tentativas. Aguarde alguns minutos antes de tentar novamente.'),
          429,
          { 'Retry-After': String(limit.retryAfterSec ?? 60) },
        );
      }

      let submitted = '';
      try {
        const formData = await request.formData();
        const raw = formData.get('code');
        submitted = typeof raw === 'string' ? raw.trim() : '';
      } catch {
        submitted = '';
      }

      if (submitted.length > 0 && constantTimeEqual(submitted, secret)) {
        await clearRateLimit(ip, env);
        // Revoke any previously presented cookie to prevent session fixation
        const previousToken = readCookie(request.headers.get('Cookie'), COOKIE_NAME);
        if (previousToken) {
          await revokeSession(secret, previousToken, env);
        }
        const session = await createSessionToken(secret);
        await storeSession(session, env);
        return new Response(null, {
          status: 303,
          headers: {
            Location: '/',
            'Set-Cookie': buildCookieHeader(session.token, COOKIE_MAX_AGE_SECONDS),
            'Cache-Control': 'no-store',
            ...SECURITY_HEADERS,
          },
        });
      }

      await recordFailedAttempt(ip, env);
      return htmlResponse(renderGatePage('Código de acesso inválido. Tente novamente.'), 401);
    }

    const cookieToken = readCookie(request.headers.get('Cookie'), COOKIE_NAME);
    if (cookieToken) {
      const verified = await verifySessionToken(secret, cookieToken);
      if (verified && (await isSessionValid(verified, cookieToken, env))) {
        const assetResponse = await env.ASSETS.fetch(request);
        return withSecurityHeaders(assetResponse);
      }
    }

    const accept = request.headers.get('Accept') ?? '';
    if (request.method === 'GET' && (accept.includes('text/html') || url.pathname === '/')) {
      return htmlResponse(renderGatePage(), 401);
    }

    return new Response('Unauthorized', {
      status: 401,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        ...SECURITY_HEADERS,
      },
    });
  },
};
