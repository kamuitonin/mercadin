const ALLOWED_AUTH_HEADER_NAMES = new Set([
  'authorization',
  'x-api-key',
  'x-webhook-secret',
  'x-webhook-token',
  'x-signature',
  'x-auth-token',
  'api-key',
]);

const BLOCKED_HOSTNAME_EXACT = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  'kubernetes.default',
  'kubernetes.default.svc',
]);

const BLOCKED_HOSTNAME_SUFFIXES = [
  '.localhost',
  '.local',
  '.localdomain',
  '.internal',
  '.home.arpa',
];

export interface ValidateUrlOptions {
  /** Allow loopback hosts (localhost, 127.0.0.1, ::1) for explicit local-first services like Ollama. */
  allowLocalhost?: boolean;
  /** Require HTTPS instead of allowing HTTP. */
  requireHttps?: boolean;
}

export interface UrlValidationResult {
  ok: boolean;
  url?: string;
  error?: string;
}

function isBlockedIpv4Octets(a: number, b: number, c: number, d: number, allowLocalhost: boolean): boolean {
  if (
    !Number.isInteger(a) ||
    !Number.isInteger(b) ||
    !Number.isInteger(c) ||
    !Number.isInteger(d) ||
    a < 0 || a > 255 ||
    b < 0 || b > 255 ||
    c < 0 || c > 255 ||
    d < 0 || d > 255
  ) {
    return true;
  }

  // 0.0.0.0/8 ("this host on this network")
  if (a === 0) return true;
  // 127.0.0.0/8 (loopback)
  if (a === 127) return !allowLocalhost;
  // 10.0.0.0/8 (RFC1918)
  if (a === 10) return true;
  // 100.64.0.0/10 (CGNAT)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 169.254.0.0/16 (link-local & cloud metadata)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (RFC1918)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.168.0.0/16 (RFC1918)
  if (a === 192 && b === 168) return true;
  // 224.0.0.0/4 (multicast) and 240.0.0.0/4 (reserved/broadcast)
  if (a >= 224) return true;

  return false;
}

function parseIpv4Part(part: string): number | null {
  if (/^0x[0-9a-f]+$/i.test(part)) return Number.parseInt(part, 16);
  if (/^0[0-7]+$/.test(part)) return Number.parseInt(part, 8);
  if (/^(0|[1-9]\d*)$/.test(part)) return Number.parseInt(part, 10);
  return null;
}

/**
 * Detects standard dotted-quad IPv4 as well as obfuscated integer/hex/octal IPv4 forms
 * (e.g., 2130706433, 0x7f000001, 0177.0.0.1, 127.1).
 * Returns [a, b, c, d] if hostname is an IPv4 literal, or null if not numeric.
 */
function parsePossibleIpv4(hostname: string): [number, number, number, number] | null {
  const parts = hostname.split('.');
  if (parts.length < 1 || parts.length > 4) return null;

  const parsed: number[] = [];
  for (const part of parts) {
    if (!part) return null;
    const val = parseIpv4Part(part);
    if (val === null || !Number.isFinite(val) || val < 0) return null;
    parsed.push(val);
  }

  if (parsed.length === 1) {
    const n = parsed[0];
    if (n > 0xffffffff) return null;
    return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
  }
  if (parsed.length === 2) {
    const [a, rest] = parsed;
    if (a > 255 || rest > 0xffffff) return null;
    return [a, (rest >>> 16) & 0xff, (rest >>> 8) & 0xff, rest & 0xff];
  }
  if (parsed.length === 3) {
    const [a, b, rest] = parsed;
    if (a > 255 || b > 255 || rest > 0xffff) return null;
    return [a, b, (rest >>> 8) & 0xff, rest & 0xff];
  }
  const [a, b, c, d] = parsed;
  if (a > 255 || b > 255 || c > 255 || d > 255) return null;
  return [a, b, c, d];
}

function expandIpv6(raw: string): number[] | null {
  let addr = raw.toLowerCase();
  const zoneIdx = addr.indexOf('%');
  if (zoneIdx >= 0) addr = addr.slice(0, zoneIdx);

  // Convert trailing dotted-quad IPv4 (e.g. ::ffff:127.0.0.1) to two hex groups
  const lastColon = addr.lastIndexOf(':');
  if (lastColon >= 0 && addr.slice(lastColon + 1).includes('.')) {
    const ipv4 = parsePossibleIpv4(addr.slice(lastColon + 1));
    if (!ipv4) return null;
    const hi = ((ipv4[0] << 8) | ipv4[1]).toString(16);
    const lo = ((ipv4[2] << 8) | ipv4[3]).toString(16);
    addr = `${addr.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = addr.split('::');
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(':').filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':').filter(Boolean) : [];
  const missing = 8 - (left.length + right.length);
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;

  const groups = [...left, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...right];
  if (groups.length !== 8) return null;

  const nums: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    nums.push(Number.parseInt(g, 16));
  }
  return nums;
}

function isBlockedIpv6(hostname: string, allowLocalhost: boolean): boolean {
  const groups = expandIpv6(hostname);
  if (!groups) return true;

  const isAllZero = groups.every((g) => g === 0);
  if (isAllZero) return true; // ::

  const isLoopback = groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1;
  if (isLoopback) return !allowLocalhost; // ::1

  // IPv4-mapped (::ffff:0:0/96) and IPv4-compatible (::/96)
  const isIpv4Mapped =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    (groups[5] === 0xffff || groups[5] === 0);
  if (isIpv4Mapped) {
    const a = (groups[6] >>> 8) & 0xff;
    const b = groups[6] & 0xff;
    const c = (groups[7] >>> 8) & 0xff;
    const d = groups[7] & 0xff;
    return isBlockedIpv4Octets(a, b, c, d, allowLocalhost);
  }

  // fc00::/7 (unique local address)
  if ((groups[0] & 0xfe00) === 0xfc00) return true;
  // fe80::/10 (link-local)
  if ((groups[0] & 0xffc0) === 0xfe80) return true;
  // ff00::/8 (multicast)
  if ((groups[0] & 0xff00) === 0xff00) return true;

  return false;
}

/**
 * Validates an external HTTP(S) URL for client-side fetches to reduce SSRF risk.
 * Blocks non-http(s) schemes, embedded credentials, private/loopback/link-local/metadata IPs
 * (including obfuscated IPv4 and IPv4-mapped IPv6), and internal hostnames.
 */
export function validateExternalHttpUrl(
  rawUrl: string | null | undefined,
  options: ValidateUrlOptions = {},
): UrlValidationResult {
  const allowLocalhost = Boolean(options.allowLocalhost);
  const requireHttps = Boolean(options.requireHttps);
  const trimmed = rawUrl?.trim();
  if (!trimmed) {
    return { ok: false, error: 'URL is missing.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'URL format is invalid.' };
  }

  if (requireHttps) {
    if (parsed.protocol !== 'https:') {
      return { ok: false, error: 'URL must use https://.' };
    }
  } else if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'URL must start with http:// or https://.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URL must not contain embedded credentials.' };
  }

  const rawHost = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  const host = rawHost.startsWith('[') && rawHost.endsWith(']')
    ? rawHost.slice(1, -1)
    : rawHost;

  if (!host) {
    return { ok: false, error: 'URL hostname is missing.' };
  }

  if (host === 'localhost' || host.endsWith('.localhost')) {
    if (!allowLocalhost) {
      return { ok: false, error: 'Localhost URLs are not allowed.' };
    }
    return { ok: true, url: parsed.toString() };
  }

  if (
    BLOCKED_HOSTNAME_EXACT.has(host) ||
    BLOCKED_HOSTNAME_SUFFIXES.some((suffix) => host.endsWith(suffix))
  ) {
    return { ok: false, error: 'Internal or metadata hostnames are not allowed.' };
  }

  if (host.includes(':')) {
    if (isBlockedIpv6(host, allowLocalhost)) {
      return { ok: false, error: 'Private, loopback, link-local, or reserved IPv6 addresses are not allowed.' };
    }
    return { ok: true, url: parsed.toString() };
  }

  const ipv4 = parsePossibleIpv4(host);
  if (ipv4) {
    if (isBlockedIpv4Octets(ipv4[0], ipv4[1], ipv4[2], ipv4[3], allowLocalhost)) {
      return { ok: false, error: 'Private, loopback, link-local, or metadata IP addresses are not allowed.' };
    }
  }

  return { ok: true, url: parsed.toString() };
}

/**
 * Validates the AI proxy URL: allows same-origin relative paths (e.g. /api/v1/ai/extract),
 * exact configured API base origin, or a safe external HTTP(S) URL.
 */
export function validateAiProxyUrl(
  rawUrl: string | null | undefined,
  configuredApiBase?: string | null,
): UrlValidationResult {
  const trimmed = rawUrl?.trim();
  if (!trimmed) {
    return { ok: false, error: 'AI proxy URL is missing.' };
  }

  // Same-origin relative path (reject protocol-relative URLs like "//evil.com")
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.includes('\\') || /[\r\n\0]/.test(trimmed)) {
      return { ok: false, error: 'Invalid relative proxy URL.' };
    }
    return { ok: true, url: trimmed };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'AI proxy URL format is invalid.' };
  }

  if (
    (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
    !parsed.username &&
    !parsed.password
  ) {
    if (typeof window !== 'undefined' && parsed.origin === window.location.origin) {
      return { ok: true, url: parsed.toString() };
    }
    if (configuredApiBase?.trim()) {
      try {
        const base = new URL(configuredApiBase.trim());
        if (parsed.origin === base.origin) {
          return { ok: true, url: parsed.toString() };
        }
      } catch {
        // Ignore malformed configured base
      }
    }
  }

  return validateExternalHttpUrl(trimmed, { allowLocalhost: false });
}

/**
 * Validates the update checker API URL against a strict GitHub API allowlist.
 */
export function validateReleasesApiUrl(rawUrl: string | null | undefined): UrlValidationResult {
  const result = validateExternalHttpUrl(rawUrl, {
    allowLocalhost: false,
    requireHttps: true,
  });
  if (!result.ok || !result.url) return result;
  const parsed = new URL(result.url);
  if (parsed.hostname.toLowerCase() !== 'api.github.com') {
    return { ok: false, error: 'Releases API URL must point to api.github.com.' };
  }
  return result;
}

/**
 * Builds safe webhook request headers, rejecting CR/LF/NUL injection and restricting
 * explicit "Header-Name: value" syntax to an allowlist of authentication headers.
 */
export function buildSafeWebhookHeaders(
  authHeader: string | null | undefined,
): { headers: Record<string, string>; error?: string } {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const trimmed = authHeader?.trim();
  if (!trimmed) return { headers };

  if (/[\r\n\0]/.test(trimmed)) {
    return { headers, error: 'Webhook auth header contains invalid control characters.' };
  }

  const colonIndex = trimmed.indexOf(':');
  if (colonIndex > 0) {
    const headerName = trimmed.slice(0, colonIndex).trim();
    const headerValue = trimmed.slice(colonIndex + 1).trim();
    const lowerName = headerName.toLowerCase();

    if (!ALLOWED_AUTH_HEADER_NAMES.has(lowerName)) {
      return {
        headers,
        error: `Disallowed webhook header "${headerName}". Use "Bearer <token>" or one of: Authorization, X-API-Key, X-Webhook-Secret, X-Webhook-Token, X-Signature, X-Auth-Token, API-Key.`,
      };
    }
    if (!headerValue) {
      return { headers, error: 'Webhook auth header value is empty.' };
    }
    headers[headerName] = headerValue;
    return { headers };
  }

  headers.Authorization = trimmed;
  return { headers };
}

/**
 * Validates that a non-empty webhook auth header string is safe to save/use.
 */
export function validateSafeWebhookAuthHeader(
  authHeader: string | null | undefined,
): { ok: boolean; error?: string } {
  const trimmed = authHeader?.trim();
  if (!trimmed) return { ok: true };
  const built = buildSafeWebhookHeaders(trimmed);
  if (built.error) return { ok: false, error: built.error };
  return { ok: true };
}
