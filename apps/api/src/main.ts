import fs from 'node:fs/promises';
import path from 'node:path';
import { createAuthService, runAuthMigrations } from '@mercadin/auth';
import { createMercadinService, runMigrations } from '@mercadin/core';
import { BetterSqlite3Adapter } from '@mercadin/core/node';
import { loadConfig } from './config.js';
import { createLogger } from './logger.js';
import { restoreLatestSnapshotIfEnabled } from './restore.js';
import { createApiServer } from './server.js';
import { createSnapshotStorage } from './storage/index.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  const storage = createSnapshotStorage(config);
  const isFileDb = config.databasePath !== ':memory:';

  if (config.trustProxy && !process.env.TRUST_PROXY_HOPS) {
    logger.warn('trust_proxy_default_hops', {
      trustProxyHops: config.trustProxyHops,
      message: 'TRUST_PROXY is enabled without explicit TRUST_PROXY_HOPS; defaulting to 1 trusted proxy hop.',
    });
  }

  if (config.snapshotSigningKey && config.snapshotSigningKey.length < 32) {
    logger.warn('snapshot_signing_key_short', {
      length: config.snapshotSigningKey.length,
      message: 'SNAPSHOT_SIGNING_KEY should be at least 32 characters long.',
    });
  }

  if (isFileDb) {
    await fs.mkdir(path.dirname(path.resolve(config.databasePath)), { recursive: true });
    await restoreLatestSnapshotIfEnabled({ config, storage, logger });
  }

  const db = new BetterSqlite3Adapter(config.databasePath);
  await db.init();
  await runMigrations(db);
  await runAuthMigrations(db);
  const service = createMercadinService(db);
  const authService = createAuthService(db);

  const server = createApiServer({
    config,
    db,
    service,
    authService,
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
