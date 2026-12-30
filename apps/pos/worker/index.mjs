const COOKIE_NAME = 'mercadin_gate';
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days
const TOKEN_MESSAGE = 'mercadin-access-gate-v1';

const encoder = new TextEncoder();

function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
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

async function computeGateToken(secret) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(TOKEN_MESSAGE));
  return bytesToHex(new Uint8Array(signature));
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

function htmlResponse(html, status) {
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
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
        },
      });
    }

    const url = new URL(request.url);

    if (
      url.pathname === '/__access/logout' &&
      (request.method === 'GET' || request.method === 'POST')
    ) {
      return new Response(null, {
        status: 303,
        headers: {
          Location: '/',
          'Set-Cookie': buildCookieHeader('', 0),
          'Cache-Control': 'no-store',
        },
      });
    }

    if (url.pathname === '/__access' && request.method === 'POST') {
      let submitted = '';
      try {
        const formData = await request.formData();
        const raw = formData.get('code');
        submitted = typeof raw === 'string' ? raw.trim() : '';
      } catch {
        submitted = '';
      }

      if (submitted.length > 0 && constantTimeEqual(submitted, secret)) {
        const token = await computeGateToken(secret);
        return new Response(null, {
          status: 303,
          headers: {
            Location: '/',
            'Set-Cookie': buildCookieHeader(token, COOKIE_MAX_AGE_SECONDS),
            'Cache-Control': 'no-store',
          },
        });
      }

      return htmlResponse(renderGatePage('Código de acesso inválido. Tente novamente.'), 401);
    }

    const cookieToken = readCookie(request.headers.get('Cookie'), COOKIE_NAME);
    if (cookieToken) {
      const expectedToken = await computeGateToken(secret);
      if (constantTimeEqual(cookieToken, expectedToken)) {
        return env.ASSETS.fetch(request);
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
      },
    });
  },
};
