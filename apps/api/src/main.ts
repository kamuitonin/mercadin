import fs from 'node:fs/promises';
import path from 'node:path';
import { createMercadinService, runMigrations } from '@mercadin/core';
import { BetterSqlite3Adapter } from '@mercadin/core/node';
import { loadConfig } from './config.js';
import { createLogger } from './logger.js';
import { createApiServer } from './server.js';
import { createSnapshotStorage } from './storage/index.js';

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  const storage = createSnapshotStorage(config);
  const isFileDb = config.databasePath !== ':memory:';

  if (isFileDb) {
    await fs.mkdir(path.dirname(path.resolve(config.databasePath)), { recursive: true });
    if (!(await fileExists(config.databasePath)) && storage.name !== 'none') {
      const latest = await storage.loadLatestSnapshot();
      if (latest) {
        await fs.writeFile(config.databasePath, latest.data);
        logger.info('snapshot_restored', {
          id: latest.meta.id,
          sizeBytes: latest.meta.sizeBytes,
          storage: storage.name,
        });
      }
    }
  }

  const db = new BetterSqlite3Adapter(config.databasePath);
  await db.init();
  await runMigrations(db);
  const service = createMercadinService(db);

  const server = createApiServer({
    config,
    db,
    service,
    storage,
    logger,
    dbPath: config.databasePath,
  });

  const saveSnapshotSafely = async (label: string) => {
    if (!isFileDb || storage.name === 'none') return;
    try {
      await db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      const data = await fs.readFile(config.databasePath);
      const meta = await storage.saveSnapshot(data, label);
      logger.info('snapshot_saved', {
        id: meta.id,
        sizeBytes: meta.sizeBytes,
        label,
        storage: storage.name,
      });
    } catch (err) {
      logger.error('snapshot_save_failed', { label, error: err });
    }
  };

  let snapshotTimer: NodeJS.Timeout | null = null;
  if (isFileDb && storage.name !== 'none' && config.snapshotIntervalMs > 0) {
    snapshotTimer = setInterval(() => {
      void saveSnapshotSafely('periodic');
    }, config.snapshotIntervalMs);
    snapshotTimer.unref();
  }

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('shutdown_started', { signal });

    if (snapshotTimer) {
      clearInterval(snapshotTimer);
      snapshotTimer = null;
    }

    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });

    await saveSnapshotSafely('shutdown');
    await db.close();
    logger.info('shutdown_completed', { signal });
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  server.listen(config.port, config.host, () => {
    logger.info('server_listening', {
      host: config.host,
      port: config.port,
      storage: storage.name,
      staticServing: Boolean(config.staticDir),
    });
  });
}

main().catch((err) => {
  process.stderr.write(`${JSON.stringify({ level: 'error', msg: 'fatal_startup', error: String(err) })}\n`);
  process.exit(1);
});
