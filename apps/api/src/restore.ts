import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ApiConfig } from './config.js';
import type { Logger } from './logger.js';
import {
  isValidSqliteHeader,
  verifySnapshotIntegrity,
  type SnapshotStorage,
} from './storage/index.js';

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

export interface RestoreSnapshotResult {
  restored: boolean;
  id?: string;
  reason?: 'in_memory' | 'storage_disabled' | 'db_exists' | 'auto_restore_disabled' | 'no_snapshot';
}

export async function restoreLatestSnapshotIfEnabled(options: {
  config: ApiConfig;
  storage: SnapshotStorage;
  logger: Logger;
}): Promise<RestoreSnapshotResult> {
  const { config, storage, logger } = options;

  if (config.databasePath === ':memory:') {
    return { restored: false, reason: 'in_memory' };
  }
  if (storage.name === 'none') {
    return { restored: false, reason: 'storage_disabled' };
  }

  const dbPath = path.resolve(config.databasePath);
  await fs.mkdir(path.dirname(dbPath), { recursive: true });
  if (await fileExists(dbPath)) {
    return { restored: false, reason: 'db_exists' };
  }

  if (!config.snapshotAutoRestore) {
    const snapshots = await storage.listSnapshots();
    if (snapshots.length > 0) {
      logger.warn('snapshot_auto_restore_disabled', {
        latestId: snapshots[0]?.id ?? null,
        storage: storage.name,
        message:
          'Automatic snapshot restore is disabled by default to prevent rolling back revoked credentials or stale authorization state. Set SNAPSHOT_AUTO_RESTORE=true only after confirming the snapshot is trusted and current.',
      });
    }
    return { restored: false, reason: 'auto_restore_disabled' };
  }

  const latest = await storage.loadLatestSnapshot();
  if (!latest) {
    return { restored: false, reason: 'no_snapshot' };
  }

  // Always verify cryptographic integrity and SQLite format before placing data at databasePath.
  verifySnapshotIntegrity(latest.data, latest.meta, config.snapshotSigningKey);
  if (!isValidSqliteHeader(latest.data)) {
    throw new Error(`Snapshot ${latest.meta.id} is not a valid SQLite database file`);
  }

  const tmpPath = `${dbPath}.${crypto.randomUUID()}.restore.tmp`;
  try {
    await fs.writeFile(tmpPath, latest.data, { flag: 'wx' });
    await fs.rename(tmpPath, dbPath);
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => {});
    throw err;
  }

  logger.warn('snapshot_auto_restored', {
    id: latest.meta.id,
    createdAt: latest.meta.createdAt,
    sizeBytes: latest.meta.sizeBytes,
    sha256: latest.meta.sha256 ?? null,
    signed: Boolean(latest.meta.signature),
    storage: storage.name,
  });

  return { restored: true, id: latest.meta.id };
}
