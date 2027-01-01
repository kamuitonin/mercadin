const PBKDF2_ITERATIONS = 600_000;
const LEGACY_PBKDF2_ITERATIONS = 100_000;
const MIN_PBKDF2_ITERATIONS = 100_000;
const MAX_PBKDF2_ITERATIONS = 5_000_000;
const PBKDF2_HASH_PREFIX = 'pbkdf2$';
const PBKDF2_FORMAT_REGEX = /^pbkdf2\$(\d+)\$([0-9a-f]+)$/i;
const SALT_BYTES = 16;
const DERIVED_KEY_BITS = 256;
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 chars, no 0/O/1/I
const HEX_TABLE: string[] = Array.from({ length: 256 }, (_, i) =>
  i.toString(16).padStart(2, '0'),
);

function getCrypto(): Crypto {
  if (
    typeof globalThis.crypto === 'undefined' ||
    typeof globalThis.crypto.getRandomValues !== 'function' ||
    typeof globalThis.crypto.subtle === 'undefined'
  ) {
    throw new Error('Web Crypto API (globalThis.crypto.subtle) is not available');
  }
  return globalThis.crypto;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += HEX_TABLE[bytes[i]];
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const clean = hex.trim().toLowerCase();
  if (clean.length % 2 !== 0 || !/^[0-9a-f]*$/.test(clean)) {
    throw new Error('Invalid hex string');
  }
  const buffer = new ArrayBuffer(clean.length / 2);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/**
 * Constant-time string comparison to avoid timing leaks on secret verification.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const lenA = a.length;
  const lenB = b.length;
  const maxLen = Math.max(lenA, lenB);
  let diff = lenA ^ lenB;
  for (let i = 0; i < maxLen; i++) {
    const ca = i < lenA ? a.charCodeAt(i) : 0;
    const cb = i < lenB ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

async function derivePbkdf2Hex(
  secret: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<string> {
  const cryptoApi = getCrypto();
  const encoder = new TextEncoder();
  const encoded = encoder.encode(secret);
  const keyMaterialBuffer = new ArrayBuffer(encoded.byteLength);
  const keyMaterialBytes = new Uint8Array(keyMaterialBuffer);
  keyMaterialBytes.set(encoded);

  const key = await cryptoApi.subtle.importKey(
    'raw',
    keyMaterialBuffer,
    'PBKDF2',
    false,
    ['deriveBits'],
  );

  const derivedBits = await cryptoApi.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt,
      iterations,
    },
    key,
    DERIVED_KEY_BITS,
  );

  return bytesToHex(new Uint8Array(derivedBits));
}

function parseStoredHash(hash: string): { iterations: number; digestHex: string } | null {
  const trimmed = hash.trim();
  if (!trimmed) return null;
  if (trimmed.toLowerCase().startsWith(PBKDF2_HASH_PREFIX)) {
    const match = PBKDF2_FORMAT_REGEX.exec(trimmed);
    if (!match) return null;
    const iterations = Number.parseInt(match[1], 10);
    if (
      !Number.isInteger(iterations) ||
      iterations < MIN_PBKDF2_ITERATIONS ||
      iterations > MAX_PBKDF2_ITERATIONS
    ) {
      return null;
    }
    return { iterations, digestHex: match[2].toLowerCase() };
  }
  // Legacy raw hex PBKDF2-SHA256 hash stored with 100,000 iterations
  if (!/^[0-9a-f]+$/i.test(trimmed)) return null;
  return { iterations: LEGACY_PBKDF2_ITERATIONS, digestHex: trimmed.toLowerCase() };
}

/**
 * Hashes a secret (password, PIN, or normalized recovery code) using PBKDF2-SHA256
 * with 600,000 iterations and a 16-byte random salt.
 * Returns a versioned hash string (`pbkdf2$<iterations>$<hex>`).
 */
export async function hashSecret(secret: string): Promise<{ hash: string; salt: string }> {
  const cryptoApi = getCrypto();
  const saltBuffer = new ArrayBuffer(SALT_BYTES);
  const salt = new Uint8Array(saltBuffer);
  cryptoApi.getRandomValues(salt);

  const digestHex = await derivePbkdf2Hex(secret, salt, PBKDF2_ITERATIONS);
  return {
    hash: `${PBKDF2_HASH_PREFIX}${PBKDF2_ITERATIONS}$${digestHex}`,
    salt: bytesToHex(salt),
  };
}

/**
 * Verifies a plaintext secret against a stored PBKDF2-SHA256 hash and hex salt
 * using constant-time comparison. Supports both versioned hashes and legacy
 * raw hex hashes (100,000 iterations).
 */
export async function verifySecret(
  secret: string,
  hash: string,
  salt: string,
): Promise<boolean> {
  if (!hash || !salt) return false;
  const parsed = parseStoredHash(hash);
  if (!parsed) return false;
  let saltBytes: Uint8Array<ArrayBuffer>;
  try {
    saltBytes = hexToBytes(salt);
  } catch {
    return false;
  }
  const derived = await derivePbkdf2Hex(secret, saltBytes, parsed.iterations);
  return constantTimeEqual(derived, parsed.digestHex);
}

/**
 * Returns true if the stored hash uses fewer PBKDF2 iterations than the current
 * recommendation and should be transparently upgraded on the next successful login.
 */
export function needsRehash(hash: string): boolean {
  const parsed = parseStoredHash(hash);
  if (!parsed) return false;
  return parsed.iterations < PBKDF2_ITERATIONS;
}

/**
 * Computes a lowercase hex SHA-256 digest of a UTF-8 string (e.g., for keying
 * rate-limit buckets without persisting raw biometric credential IDs).
 */
export async function sha256Hex(value: string): Promise<string> {
  const cryptoApi = getCrypto();
  const encoded = new TextEncoder().encode(value);
  const digest = await cryptoApi.subtle.digest('SHA-256', encoded);
  return bytesToHex(new Uint8Array(digest));
}

/**
 * Generates a human-friendly recovery code formatted as XXXX-XXXX-XXXX-XXXX
 * using an unambiguous 32-character alphabet (no 0/O/1/I).
 */
export function generateRecoveryCode(): string {
  const cryptoApi = getCrypto();
  const randomBytes = new Uint8Array(16);
  cryptoApi.getRandomValues(randomBytes);

  let chars = '';
  for (let i = 0; i < 16; i++) {
    chars += RECOVERY_ALPHABET[randomBytes[i] & 31];
  }
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}-${chars.slice(12, 16)}`;
}

/**
 * Normalizes a recovery code by trimming, uppercasing, and stripping dashes/spaces.
 */
export function normalizeRecoveryCode(code: string): string {
  return code.trim().toUpperCase().replace(/[\s-]+/g, '');
}
