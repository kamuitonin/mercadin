export interface WebAuthnUserInfo {
  id: string;
  username: string;
  displayName: string;
}

export interface WebAuthnCredentialResult {
  credentialId: string;
}

function bufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 =
    typeof globalThis.btoa === 'function'
      ? globalThis.btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBuffer(base64url: string): ArrayBuffer {
  const padded = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const base64 = padded + '='.repeat(padLen);

  let bytes: Uint8Array;
  if (typeof globalThis.atob === 'function') {
    const binary = globalThis.atob(base64);
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
  } else {
    bytes = new Uint8Array(Buffer.from(base64, 'base64'));
  }

  const out = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(out).set(bytes);
  return out;
}

function randomChallenge(): ArrayBuffer {
  const buffer = new ArrayBuffer(32);
  globalThis.crypto.getRandomValues(new Uint8Array(buffer));
  return buffer;
}

/**
 * Checks whether WebAuthn platform biometry (Touch ID, Face ID, Windows Hello, Android fingerprint)
 * is supported and available in the current secure context.
 */
export async function isBiometryAvailable(): Promise<boolean> {
  try {
    if (typeof globalThis.window === 'undefined') return false;
    if (!globalThis.window.isSecureContext) return false;
    if (typeof globalThis.PublicKeyCredential !== 'function') return false;
    if (
      typeof globalThis.navigator?.credentials?.create !== 'function' ||
      typeof globalThis.navigator?.credentials?.get !== 'function'
    ) {
      return false;
    }
    if (
      typeof globalThis.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !==
      'function'
    ) {
      return false;
    }
    return await globalThis.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

/**
 * Registers a local platform biometric credential via WebAuthn.
 * Returns the base64url-encoded credentialId to store in user_biometrics.
 */
export async function enrollBiometric(
  user: WebAuthnUserInfo,
  rpName: string = 'Mercadin',
): Promise<WebAuthnCredentialResult> {
  const available = await isBiometryAvailable();
  if (!available) {
    throw new Error('Platform biometry is not available in this context');
  }

  const encodedUserId = new TextEncoder().encode(user.id);
  const userIdBuffer = new ArrayBuffer(encodedUserId.byteLength);
  new Uint8Array(userIdBuffer).set(encodedUserId);

  const credential = await globalThis.navigator.credentials.create({
    publicKey: {
      challenge: randomChallenge(),
      rp: { name: rpName },
      user: {
        id: userIdBuffer,
        name: user.username,
        displayName: user.displayName,
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 }, // ES256
        { type: 'public-key', alg: -257 }, // RS256
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60_000,
      attestation: 'none',
    },
  });

  if (!credential || credential.type !== 'public-key') {
    throw new Error('Biometric registration was cancelled or failed');
  }

  const pkCred = credential as PublicKeyCredential;
  return { credentialId: bufferToBase64Url(pkCred.rawId) };
}

/**
 * Prompts the device platform authenticator to verify one of the given credentialIds.
 * Returns the matched base64url-encoded credentialId.
 */
export async function authenticateBiometric(
  allowedCredentialIds: string[],
): Promise<WebAuthnCredentialResult> {
  const available = await isBiometryAvailable();
  if (!available) {
    throw new Error('Platform biometry is not available in this context');
  }

  const ids = allowedCredentialIds.map((id) => id.trim()).filter((id) => id.length > 0);
  if (ids.length === 0) {
    throw new Error('No biometric credentials available');
  }

  const assertion = await globalThis.navigator.credentials.get({
    publicKey: {
      challenge: randomChallenge(),
      allowCredentials: ids.map((id) => ({
        type: 'public-key',
        id: base64UrlToBuffer(id),
      })),
      userVerification: 'required',
      timeout: 60_000,
    },
  });

  if (!assertion || assertion.type !== 'public-key') {
    throw new Error('Biometric authentication was cancelled or failed');
  }

  const pkAssertion = assertion as PublicKeyCredential;
  return { credentialId: bufferToBase64Url(pkAssertion.rawId) };
}
