import crypto from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  SnapshotManifestSchema,
  computeSnapshotSha256,
  computeSnapshotSignature,
  verifySnapshotIntegrity,
  type SnapshotManifest,
} from './integrity.js';
import type { SnapshotMeta, SnapshotStorage } from './types.js';

const VALID_SNAPSHOT_ID = /^[a-zA-Z0-9._-]+\.sqlite$/;
const O_NOFOLLOW = fsConstants.O_NOFOLLOW ?? 0;

function sanitizeLabel(label?: string): string {
  if (!label) return 'snapshot';
  const cleaned = label.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  return cleaned.length > 0 ? cleaned : 'snapshot';
}

function manifestPathFor(snapshotPath: string): string {
  return `${snapshotPath}.meta.json`;
}

async function atomicWriteFile(target: string, data: Buffer | string): Promise<void> {
  const tmp = `${target}.${crypto.randomUUID()}.tmp`;
  try {
    await fs.writeFile(tmp, data, { flag: 'wx' });
    await fs.rename(tmp, target);
  } catch (err) {
    await fs.unlink(tmp).catch(() => {});
    throw err;
  }
}

export interface LocalDiskSnapshotStorageOptions {
  signingKey?: string | null;
  requireManifest?: boolean;
}

export class LocalDiskSnapshotStorage implements SnapshotStorage {
  readonly name = 'local';
  private readonly baseDir: string;
  private readonly signingKey: string | null;
  private readonly requireManifest: boolean;

  constructor(baseDir: string, options: LocalDiskSnapshotStorageOptions = {}) {
    this.baseDir = path.resolve(baseDir);
    const trimmedKey = options.signingKey?.trim();
    this.signingKey = trimmedKey && trimmedKey.length > 0 ? trimmedKey : null;
    this.requireManifest = options.requireManifest ?? true;
  }

  private resolveSafePath(id: string): string {
    if (!VALID_SNAPSHOT_ID.test(id) || id.includes('..')) {
      throw new Error(`Invalid snapshot id: ${id}`);
    }
    const resolved = path.resolve(this.baseDir, id);
    const baseWithSep = this.baseDir.endsWith(path.sep) ? this.baseDir : `${this.baseDir}${path.sep}`;
    if (!resolved.startsWith(baseWithSep)) {
      throw new Error(`Snapshot path escapes base directory: ${id}`);
    }
    return resolved;
  }

  private async readRegularFileSafe(filePath: string): Promise<Buffer | null> {
    let realBaseDir: string;
    try {
      realBaseDir = await fs.realpath(this.baseDir);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw err;
    }

    let lstat;
    try {
      lstat = await fs.lstat(filePath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw err;
    }

    if (lstat.isSymbolicLink() || !lstat.isFile()) {
      throw new Error(`Refusing to read non-regular snapshot file: ${path.basename(filePath)}`);
    }

    let handle;
    try {
      handle = await fs.open(filePath, fsConstants.O_RDONLY | O_NOFOLLOW);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') return null;
      if (code === 'ELOOP') {
        throw new Error(`Refusing to follow symlink for snapshot file: ${path.basename(filePath)}`);
      }
      throw err;
    }

    try {
      const fstat = await handle.stat();
      if (!fstat.isFile()) {
        throw new Error(`Refusing to read non-regular snapshot file: ${path.basename(filePath)}`);
      }
      if (lstat.dev !== fstat.dev || lstat.ino !== fstat.ino) {
        throw new Error(`Snapshot file changed during open: ${path.basename(filePath)}`);
      }
      const realFilePath = await fs.realpath(filePath);
      const baseWithSep = realBaseDir.endsWith(path.sep) ? realBaseDir : `${realBaseDir}${path.sep}`;
      if (!realFilePath.startsWith(baseWithSep)) {
        throw new Error(`Snapshot path escapes base directory: ${path.basename(filePath)}`);
      }
      return await handle.readFile();
    } finally {
      await handle.close();
    }
  }

  private async readManifest(id: string, snapshotPath: string): Promise<SnapshotManifest | null> {
    const raw = await this.readRegularFileSafe(manifestPathFor(snapshotPath));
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
    await fs.mkdir(this.baseDir, { recursive: true });
    const now = new Date();
    const stamp = now.toISOString().replace(/[:.]/g, '-');
    const safeLabel = sanitizeLabel(label);
    const id = `${stamp}-${safeLabel}.sqlite`;
    const target = this.resolveSafePath(id);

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

    await atomicWriteFile(target, data);
    await atomicWriteFile(manifestPathFor(target), `${JSON.stringify(meta, null, 2)}\n`);

    return meta;
  }

  async listSnapshots(): Promise<SnapshotMeta[]> {
    let entries: string[];
    try {
      entries = await fs.readdir(this.baseDir);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw err;
    }

    const metas: SnapshotMeta[] = [];
    for (const entry of entries) {
      if (!VALID_SNAPSHOT_ID.test(entry)) continue;
      const fullPath = this.resolveSafePath(entry);
      let stat;
      try {
        stat = await fs.lstat(fullPath);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') continue;
        throw err;
      }
      if (stat.isSymbolicLink() || !stat.isFile()) continue;

      let manifest: SnapshotManifest | null = null;
      try {
        manifest = await this.readManifest(entry, fullPath);
      } catch {
        // Keep listing corrupt entries without trusting unverified metadata; loadSnapshot enforces verification.
        manifest = null;
      }

      metas.push({
        id: entry,
        createdAt: manifest?.createdAt ?? stat.mtime.toISOString(),
        sizeBytes: stat.size,
        ...(manifest ? { sha256: manifest.sha256 } : {}),
        ...(manifest?.signature ? { signature: manifest.signature } : {}),
      });
    }

    // Sort newest first (ISO timestamp prefix makes lexicographical sort reliable, fallback to mtime).
    metas.sort((a, b) => b.id.localeCompare(a.id));
    return metas;
  }

  async loadSnapshot(id: string): Promise<Buffer | null> {
    const fullPath = this.resolveSafePath(id);
    const data = await this.readRegularFileSafe(fullPath);
    if (!data) return null;

    const manifest = await this.readManifest(id, fullPath);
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
