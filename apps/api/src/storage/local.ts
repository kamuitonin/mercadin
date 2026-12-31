import fs from 'node:fs/promises';
import path from 'node:path';
import type { SnapshotMeta, SnapshotStorage } from './types.js';

const VALID_SNAPSHOT_ID = /^[a-zA-Z0-9._-]+\.sqlite$/;

function sanitizeLabel(label?: string): string {
  if (!label) return 'snapshot';
  const cleaned = label.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  return cleaned.length > 0 ? cleaned : 'snapshot';
}

export class LocalDiskSnapshotStorage implements SnapshotStorage {
  readonly name = 'local';
  private readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(baseDir);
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

  async saveSnapshot(data: Buffer, label?: string): Promise<SnapshotMeta> {
    await fs.mkdir(this.baseDir, { recursive: true });
    const now = new Date();
    const stamp = now.toISOString().replace(/[:.]/g, '-');
    const safeLabel = sanitizeLabel(label);
    const id = `${stamp}-${safeLabel}.sqlite`;
    const target = this.resolveSafePath(id);
    const tmp = `${target}.tmp`;

    await fs.writeFile(tmp, data);
    await fs.rename(tmp, target);

    return {
      id,
      createdAt: now.toISOString(),
      sizeBytes: data.length,
    };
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
      const stat = await fs.stat(fullPath);
      if (!stat.isFile()) continue;
      metas.push({
        id: entry,
        createdAt: stat.mtime.toISOString(),
        sizeBytes: stat.size,
      });
    }

    // Sort newest first (ISO timestamp prefix makes lexicographical sort reliable, fallback to mtime).
    metas.sort((a, b) => b.id.localeCompare(a.id));
    return metas;
  }

  async loadSnapshot(id: string): Promise<Buffer | null> {
    const fullPath = this.resolveSafePath(id);
    try {
      return await fs.readFile(fullPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw err;
    }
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
