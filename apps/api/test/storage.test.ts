import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { createLogger } from '../src/logger.js';
import { LocalDiskSnapshotStorage, createSnapshotStorage } from '../src/storage/index.js';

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
    expect(() =>
      createSnapshotStorage(loadConfig({ SNAPSHOT_STORAGE: 'gcs', SNAPSHOT_GCS_BUCKET: 'b' })),
    ).toThrow(/not bundled/);
    expect(() => createSnapshotStorage(loadConfig({ SNAPSHOT_STORAGE: 's3' }))).toThrow(
      /SNAPSHOT_S3_BUCKET/,
    );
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
