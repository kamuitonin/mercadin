import {
  SnapshotManifestSchema,
  computeSnapshotSha256,
  computeSnapshotSignature,
  verifySnapshotIntegrity,
  type SnapshotManifest,
} from './integrity.js';
import type { SnapshotMeta, SnapshotStorage } from './types.js';

const VALID_SNAPSHOT_ID = /^[a-zA-Z0-9._-]+\.sqlite$/;
const VALID_BUCKET_NAME = /^[a-z0-9._-]+$/i;
const METADATA_TOKEN_URL =
  'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';

function sanitizeLabel(label?: string): string {
  if (!label) return 'snapshot';
  const cleaned = label.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  return cleaned.length > 0 ? cleaned : 'snapshot';
}

function normalizePrefix(prefix?: string): string {
  if (!prefix) return '';
  return prefix.trim().replace(/^\/+|\/+$/g, '');
}

interface GcsListItem {
  name?: string;
  size?: string | number;
  updated?: string;
  timeCreated?: string;
}

interface GcsListResponse {
  items?: GcsListItem[];
  nextPageToken?: string;
}

export interface GcsSnapshotStorageOptions {
  prefix?: string;
  signingKey?: string | null;
  requireManifest?: boolean;
  fetchImpl?: typeof fetch;
  getAccessToken?: () => Promise<string>;
}

export class GcsSnapshotStorage implements SnapshotStorage {
  readonly name = 'gcs';
  private readonly bucket: string;
  private readonly prefix: string;
  private readonly signingKey: string | null;
  private readonly requireManifest: boolean;
  private readonly fetchFn: typeof fetch;
  private readonly customGetAccessToken: (() => Promise<string>) | null;
  private cachedToken: { token: string; expiresAtMs: number } | null = null;

  constructor(bucket: string, options: GcsSnapshotStorageOptions = {}) {
    const trimmedBucket = bucket.trim();
    if (!trimmedBucket || !VALID_BUCKET_NAME.test(trimmedBucket)) {
      throw new Error(`Invalid GCS bucket name: ${bucket}`);
    }
    this.bucket = trimmedBucket;
    this.prefix = normalizePrefix(options.prefix);
    const trimmedKey = options.signingKey?.trim();
    this.signingKey = trimmedKey && trimmedKey.length > 0 ? trimmedKey : null;
    this.requireManifest = options.requireManifest ?? true;
    this.fetchFn = options.fetchImpl ?? globalThis.fetch;
    this.customGetAccessToken = options.getAccessToken ?? null;
  }

  private assertValidId(id: string): void {
    if (!VALID_SNAPSHOT_ID.test(id) || id.includes('..')) {
      throw new Error(`Invalid snapshot id: ${id}`);
    }
  }

  private objectNameFor(id: string): string {
    return this.prefix ? `${this.prefix}/${id}` : id;
  }

  private manifestNameFor(id: string): string {
    return `${this.objectNameFor(id)}.meta.json`;
  }

  private async getAccessToken(): Promise<string> {
    if (this.customGetAccessToken) {
      return this.customGetAccessToken();
    }
    const envToken = process.env.GCS_ACCESS_TOKEN?.trim();
    if (envToken) {
      return envToken;
    }

    const nowMs = Date.now();
    if (this.cachedToken && this.cachedToken.expiresAtMs - 60_000 > nowMs) {
      return this.cachedToken.token;
    }

    const res = await this.fetchFn(METADATA_TOKEN_URL, {
      method: 'GET',
      headers: { 'Metadata-Flavor': 'Google' },
    });
    if (!res.ok) {
      throw new Error(
        `Failed to fetch GCP metadata access token (HTTP ${res.status}). ` +
          'Ensure the service runs on GCP or set GCS_ACCESS_TOKEN.',
      );
    }
    const payload = (await res.json()) as {
      access_token?: unknown;
      expires_in?: unknown;
    };
    if (typeof payload.access_token !== 'string' || payload.access_token.trim().length === 0) {
      throw new Error('GCP metadata server returned an invalid access_token response');
    }
    const expiresInSec =
      typeof payload.expires_in === 'number' && Number.isFinite(payload.expires_in)
        ? payload.expires_in
        : 300;
    this.cachedToken = {
      token: payload.access_token,
      expiresAtMs: nowMs + expiresInSec * 1000,
    };
    return payload.access_token;
  }

  private async uploadObject(
    objectName: string,
    body: Buffer | string,
    contentType: string,
  ): Promise<void> {
    const token = await this.getAccessToken();
    const url =
      `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(this.bucket)}/o` +
      `?uploadType=media&name=${encodeURIComponent(objectName)}`;
    const payload = typeof body === 'string' ? body : new Uint8Array(body);

    const res = await this.fetchFn(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': contentType,
      },
      body: payload,
    });
    if (!res.ok) {
      throw new Error(`GCS upload failed for ${objectName} (HTTP ${res.status})`);
    }
  }

  private async downloadObject(objectName: string): Promise<Buffer | null> {
    const token = await this.getAccessToken();
    const url =
      `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(this.bucket)}/o/` +
      `${encodeURIComponent(objectName)}?alt=media`;

    const res = await this.fetchFn(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      throw new Error(`GCS download failed for ${objectName} (HTTP ${res.status})`);
    }
    const ab = await res.arrayBuffer();
    return Buffer.from(ab);
  }

  private async readManifest(id: string): Promise<SnapshotManifest | null> {
    const raw = await this.downloadObject(this.manifestNameFor(id));
    if (!raw) return null;
    let json: unknown;
    try {
      json = JSON.parse(raw.toString('utf8'));
    } catch {
      throw new Error(`Invalid snapshot manifest JSON: ${id}`);
    }
    const parsed = SnapshotManifestSchema.safeParse(json);
    if (!parsed.success || parsed.data.id !== id) {
      throw new Error(`Invalid snapshot manifest metadata: ${id}`);
    }
    return parsed.data;
  }

  async saveSnapshot(data: Buffer, label?: string): Promise<SnapshotMeta> {
    const now = new Date();
    const stamp = now.toISOString().replace(/[:.]/g, '-');
    const safeLabel = sanitizeLabel(label);
    const id = `${stamp}-${safeLabel}.sqlite`;
    this.assertValidId(id);

    const sha256 = computeSnapshotSha256(data);
    const signature = this.signingKey
      ? computeSnapshotSignature(id, data.length, sha256, this.signingKey)
      : undefined;

    const meta: SnapshotMeta = {
      id,
      createdAt: now.toISOString(),
      sizeBytes: data.length,
      sha256,
      ...(signature ? { signature } : {}),
    };

    await this.uploadObject(this.objectNameFor(id), data, 'application/octet-stream');
    await this.uploadObject(
      this.manifestNameFor(id),
      `${JSON.stringify(meta, null, 2)}\n`,
      'application/json',
    );

    return meta;
  }

  async listSnapshots(): Promise<SnapshotMeta[]> {
    const listPrefix = this.prefix ? `${this.prefix}/` : '';
    const token = await this.getAccessToken();
    const items: GcsListItem[] = [];
    let pageToken: string | undefined;

    do {
      const params = new URLSearchParams();
      if (listPrefix) {
        params.set('prefix', listPrefix);
      }
      if (pageToken) {
        params.set('pageToken', pageToken);
      }
      const query = params.toString();
      const url =
        `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(this.bucket)}/o` +
        (query ? `?${query}` : '');
      const res = await this.fetchFn(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (!res.ok) {
        throw new Error(`GCS listSnapshots failed (HTTP ${res.status})`);
      }
      const data = (await res.json()) as GcsListResponse;
      if (Array.isArray(data.items)) {
        items.push(...data.items);
      }
      pageToken = data.nextPageToken;
    } while (pageToken);

    const metas: SnapshotMeta[] = [];
    for (const item of items) {
      if (typeof item.name !== 'string') continue;
      if (listPrefix && !item.name.startsWith(listPrefix)) continue;
      const relative = listPrefix ? item.name.slice(listPrefix.length) : item.name;
      if (!relative || relative.includes('/') || !VALID_SNAPSHOT_ID.test(relative)) {
        continue;
      }

      let manifest: SnapshotManifest | null = null;
      try {
        manifest = await this.readManifest(relative);
      } catch {
        // Keep listing corrupt entries without trusting unverified metadata; loadSnapshot enforces verification.
        manifest = null;
      }

      metas.push({
        id: relative,
        createdAt:
          manifest?.createdAt ??
          item.updated ??
          item.timeCreated ??
          new Date(0).toISOString(),
        sizeBytes: Number(item.size ?? 0),
        ...(manifest ? { sha256: manifest.sha256 } : {}),
        ...(manifest?.signature ? { signature: manifest.signature } : {}),
      });
    }

    metas.sort((a, b) => b.id.localeCompare(a.id));
    return metas;
  }

  async loadSnapshot(id: string): Promise<Buffer | null> {
    this.assertValidId(id);
    const data = await this.downloadObject(this.objectNameFor(id));
    if (!data) return null;

    const manifest = await this.readManifest(id);
    if (!manifest) {
      if (this.requireManifest || this.signingKey) {
        throw new Error(`Snapshot integrity manifest missing: ${id}`);
      }
      return data;
    }

    verifySnapshotIntegrity(data, manifest, this.signingKey);
    return data;
  }

  async loadLatestSnapshot(): Promise<{ meta: SnapshotMeta; data: Buffer } | null> {
    const list = await this.listSnapshots();
    const latest = list[0];
    if (!latest) return null;
    const data = await this.loadSnapshot(latest.id);
    if (!data) return null;
    return { meta: latest, data };
  }
}
