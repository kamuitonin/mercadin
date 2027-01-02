import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { createLogger } from '../src/logger.js';
import {
  GcsSnapshotStorage,
  LocalDiskSnapshotStorage,
  createSnapshotStorage,
} from '../src/storage/index.js';

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
});

describe('LocalDiskSnapshotStorage', () => {
  it('saves, lists newest first, and loads snapshots', async () => {
    const dir = await makeTempDir('mercadin-snap-');
    const storage = new LocalDiskSnapshotStorage(dir);

    expect(await storage.listSnapshots()).toEqual([]);
    expect(await storage.loadLatestSnapshot()).toBeNull();

    const first = await storage.saveSnapshot(Buffer.from('first-db'), 'boot');
    await new Promise((r) => setTimeout(r, 15));
    const second = await storage.saveSnapshot(Buffer.from('second-db'), 'manual');

    const list = await storage.listSnapshots();
    expect(list.length).toBe(2);
    expect(list[0].id).toBe(second.id);
    expect(list[1].id).toBe(first.id);

    const loaded = await storage.loadSnapshot(first.id);
    expect(loaded?.toString('utf8')).toBe('first-db');

    const latest = await storage.loadLatestSnapshot();
    expect(latest?.meta.id).toBe(second.id);
    expect(latest?.data.toString('utf8')).toBe('second-db');
  });

  it('rejects path traversal snapshot IDs', async () => {
    const dir = await makeTempDir('mercadin-snap-trav-');
    const storage = new LocalDiskSnapshotStorage(dir);

    await expect(storage.loadSnapshot('../secret.sqlite')).rejects.toThrow(/Invalid snapshot id/);
    await expect(storage.loadSnapshot('..\\secret.sqlite')).rejects.toThrow(/Invalid snapshot id/);
    await expect(storage.loadSnapshot('sub/file.sqlite')).rejects.toThrow(/Invalid snapshot id/);
    await expect(storage.loadSnapshot('notes.txt')).rejects.toThrow(/Invalid snapshot id/);
  });
});

describe('loadConfig & createSnapshotStorage', () => {
  it('returns safe local-first defaults', () => {
    const cfg = loadConfig({});
    expect(cfg.host).toBe('127.0.0.1');
    expect(cfg.port).toBe(8787);
    expect(cfg.trustProxy).toBe(false);
    expect(cfg.snapshotStorage).toBe('local');
    expect(cfg.apiAdminToken).toBeNull();
    expect(cfg.corsOrigins).toContain('http://localhost:5173');
  });

  it('parses TRUST_PROXY, CORS_ORIGINS, and rejects invalid PORT', () => {
    const cfg = loadConfig({
      TRUST_PROXY: 'true',
      CORS_ORIGINS: 'https://a.example, https://b.example',
      PORT: '9000',
      SNAPSHOT_STORAGE: 'none',
    });
    expect(cfg.trustProxy).toBe(true);
    expect(cfg.corsOrigins).toEqual(['https://a.example', 'https://b.example']);
    expect(cfg.port).toBe(9000);
    expect(createSnapshotStorage(cfg).name).toBe('none');

    expect(() => loadConfig({ PORT: '99999' })).toThrow();
  });

  it('validates optional cloud snapshot adapter config without bundling SDKs', () => {
    expect(() => createSnapshotStorage(loadConfig({ SNAPSHOT_STORAGE: 'gcs' }))).toThrow(
      /SNAPSHOT_GCS_BUCKET/,
    );
    expect(
      createSnapshotStorage(loadConfig({ SNAPSHOT_STORAGE: 'gcs', SNAPSHOT_GCS_BUCKET: 'b' })).name,
    ).toBe('gcs');
    expect(() => createSnapshotStorage(loadConfig({ SNAPSHOT_STORAGE: 's3' }))).toThrow(
      /SNAPSHOT_S3_BUCKET/,
    );
  });
});

function createMockGcsFetch(options: { metadataToken?: string } = {}) {
  const objects = new Map<string, { data: Buffer; updated: string }>();
  let metadataCalls = 0;

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.toString());

    if (url.hostname === 'metadata.google.internal') {
      metadataCalls += 1;
      return new Response(
        JSON.stringify({
          access_token: options.metadataToken ?? 'meta-token-123',
          expires_in: 3600,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    const method = (init?.method ?? 'GET').toUpperCase();
    if (method === 'POST' && url.pathname.startsWith('/upload/storage/v1/b/')) {
      const name = url.searchParams.get('name') ?? '';
      const raw = init?.body;
      const data =
        typeof raw === 'string'
          ? Buffer.from(raw, 'utf8')
          : raw instanceof Uint8Array
            ? Buffer.from(raw)
            : Buffer.alloc(0);
      objects.set(name, { data, updated: new Date().toISOString() });
      return new Response(JSON.stringify({ name, size: String(data.length) }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (method === 'GET' && url.pathname.endsWith('/o')) {
      const prefix = url.searchParams.get('prefix') ?? '';
      const items = [...objects.entries()]
        .filter(([name]) => !prefix || name.startsWith(prefix))
        .map(([name, entry]) => ({
          name,
          size: String(entry.data.length),
          updated: entry.updated,
        }));
      return new Response(JSON.stringify({ items }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (method === 'GET' && url.searchParams.get('alt') === 'media') {
      const parts = url.pathname.split('/o/');
      const objectName = decodeURIComponent(parts[1] ?? '');
      const entry = objects.get(objectName);
      if (!entry) {
        return new Response('Not found', { status: 404 });
      }
      return new Response(new Uint8Array(entry.data), { status: 200 });
    }

    return new Response('Unexpected mock request', { status: 400 });
  };

  return {
    fetchImpl,
    objects,
    getMetadataCalls: () => metadataCalls,
  };
}

describe('GcsSnapshotStorage', () => {
  it('saves, lists newest first, loads snapshots, and returns null on 404', async () => {
    const mock = createMockGcsFetch();
    const storage = new GcsSnapshotStorage('my-bucket', {
      prefix: 'mercadin/snapshots',
      fetchImpl: mock.fetchImpl,
      getAccessToken: async () => 'test-token',
    });

    expect(await storage.listSnapshots()).toEqual([]);
    expect(await storage.loadLatestSnapshot()).toBeNull();
    expect(await storage.loadSnapshot('missing.sqlite')).toBeNull();

    const first = await storage.saveSnapshot(Buffer.from('first-gcs-db'), 'boot');
    await new Promise((r) => setTimeout(r, 15));
    const second = await storage.saveSnapshot(Buffer.from('second-gcs-db'), 'manual');

    const list = await storage.listSnapshots();
    expect(list.length).toBe(2);
    expect(list[0].id).toBe(second.id);
    expect(list[1].id).toBe(first.id);

    const loaded = await storage.loadSnapshot(first.id);
    expect(loaded?.toString('utf8')).toBe('first-gcs-db');

    const latest = await storage.loadLatestSnapshot();
    expect(latest?.meta.id).toBe(second.id);
    expect(latest?.data.toString('utf8')).toBe('second-gcs-db');
  });

  it('enforces integrity checks and HMAC signing key verification', async () => {
    const mock = createMockGcsFetch();
    const signingKey = 'a'.repeat(32);
    const storage = new GcsSnapshotStorage('my-bucket', {
      prefix: 'mercadin/snapshots',
      signingKey,
      fetchImpl: mock.fetchImpl,
      getAccessToken: async () => 'test-token',
    });

    const saved = await storage.saveSnapshot(Buffer.from('signed-db'), 'signed');
    expect(saved.signature).toBeTruthy();
    expect((await storage.loadSnapshot(saved.id))?.toString('utf8')).toBe('signed-db');

    // Corrupt stored snapshot bytes
    const key = `mercadin/snapshots/${saved.id}`;
    mock.objects.set(key, {
      data: Buffer.from('corrupt-db'),
      updated: new Date().toISOString(),
    });
    await expect(storage.loadSnapshot(saved.id)).rejects.toThrow(/integrity check failed/i);
  });

  it('rejects path traversal and invalid snapshot IDs', async () => {
    const mock = createMockGcsFetch();
    const storage = new GcsSnapshotStorage('my-bucket', {
      fetchImpl: mock.fetchImpl,
      getAccessToken: async () => 'test-token',
    });

    await expect(storage.loadSnapshot('../secret.sqlite')).rejects.toThrow(/Invalid snapshot id/);
    await expect(storage.loadSnapshot('sub/file.sqlite')).rejects.toThrow(/Invalid snapshot id/);
    await expect(storage.loadSnapshot('notes.txt')).rejects.toThrow(/Invalid snapshot id/);
  });

  it('fetches and caches access token from GCP metadata server', async () => {
    const prevEnv = process.env.GCS_ACCESS_TOKEN;
    delete process.env.GCS_ACCESS_TOKEN;
    try {
      const mock = createMockGcsFetch({ metadataToken: 'cached-meta-token' });
      const storage = new GcsSnapshotStorage('my-bucket', {
        fetchImpl: mock.fetchImpl,
      });

      await storage.listSnapshots();
      await storage.listSnapshots();
      expect(mock.getMetadataCalls()).toBe(1);
    } finally {
      if (prevEnv === undefined) {
        delete process.env.GCS_ACCESS_TOKEN;
      } else {
        process.env.GCS_ACCESS_TOKEN = prevEnv;
      }
    }
  });
});

describe('createLogger', () => {
  it('emits structured JSON and redacts sensitive fields recursively', () => {
    const lines: string[] = [];
    const logger = createLogger('info', { write: (line) => lines.push(line) });

    logger.debug('ignored_debug', { ok: true });
    logger.info('request_done', {
      path: '/api/v1/snapshots',
      apiKey: 'secret-value',
      nested: { authorization: 'Bearer abc', safe: 42 },
    });

    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0]);
    expect(parsed.level).toBe('info');
    expect(parsed.msg).toBe('request_done');
    expect(parsed.apiKey).toBe('[REDACTED]');
    expect(parsed.nested.authorization).toBe('[REDACTED]');
    expect(parsed.nested.safe).toBe(42);
  });
});
