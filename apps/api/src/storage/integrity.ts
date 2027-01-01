import crypto from 'node:crypto';
import { z } from 'zod';

const HEX_SHA256 = /^[0-9a-f]{64}$/i;
const SQLITE_HEADER_MAGIC = Buffer.from('SQLite format 3\0', 'utf8');

export const SnapshotManifestSchema = z.object({
  id: z.string().min(1),
  createdAt: z.string().min(1),
  sizeBytes: z.number().int().min(0),
  sha256: z.string().regex(HEX_SHA256),
  signature: z.string().regex(HEX_SHA256).optional(),
});

export type SnapshotManifest = z.infer<typeof SnapshotManifestSchema>;

function timingSafeHexEqual(actualHex: string, expectedHex: string): boolean {
  if (!HEX_SHA256.test(actualHex) || !HEX_SHA256.test(expectedHex)) {
    return false;
  }
  const actualBuf = Buffer.from(actualHex, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function computeSnapshotSha256(data: Buffer): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

export function computeSnapshotSignature(
  id: string,
  sizeBytes: number,
  sha256Hex: string,
  signingKey: string,
): string {
  const payload = `mercadin-snapshot-v1\n${id}\n${sizeBytes}\n${sha256Hex.toLowerCase()}`;
  return crypto.createHmac('sha256', signingKey).update(payload, 'utf8').digest('hex');
}

export function isValidSqliteHeader(data: Buffer): boolean {
  return data.length >= 100 && data.subarray(0, 16).equals(SQLITE_HEADER_MAGIC);
}

export function verifySnapshotIntegrity(
  data: Buffer,
  meta: { id: string; sizeBytes: number; sha256?: string; signature?: string },
  signingKey?: string | null,
): void {
  if (data.length !== meta.sizeBytes) {
    throw new Error(
      `Snapshot integrity check failed for ${meta.id}: size mismatch (expected ${meta.sizeBytes}, got ${data.length})`,
    );
  }

  if (!meta.sha256 || !HEX_SHA256.test(meta.sha256)) {
    throw new Error(`Snapshot integrity check failed for ${meta.id}: missing or invalid SHA-256`);
  }

  const actualSha256 = computeSnapshotSha256(data);
  if (!timingSafeHexEqual(actualSha256, meta.sha256)) {
    throw new Error(`Snapshot integrity check failed for ${meta.id}: SHA-256 mismatch`);
  }

  if (signingKey) {
    if (!meta.signature || !HEX_SHA256.test(meta.signature)) {
      throw new Error(
        `Snapshot signature verification failed for ${meta.id}: missing or invalid HMAC signature`,
      );
    }
    const expectedSig = computeSnapshotSignature(meta.id, meta.sizeBytes, actualSha256, signingKey);
    if (!timingSafeHexEqual(meta.signature, expectedSig)) {
      throw new Error(`Snapshot signature verification failed for ${meta.id}: HMAC mismatch`);
    }
  } else if (meta.signature) {
    throw new Error(
      `Snapshot signature verification failed for ${meta.id}: snapshot is signed but SNAPSHOT_SIGNING_KEY is not configured`,
    );
  }
}
