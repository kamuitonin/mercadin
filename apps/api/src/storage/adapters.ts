import type { ApiConfig } from '../config.js';
import { LocalDiskSnapshotStorage } from './local.js';
import type { SnapshotMeta, SnapshotStorage } from './types.js';

export class NoopSnapshotStorage implements SnapshotStorage {
  readonly name = 'none';

  async saveSnapshot(): Promise<SnapshotMeta> {
    throw new Error('Snapshot storage is disabled (SNAPSHOT_STORAGE=none)');
  }

  async listSnapshots(): Promise<SnapshotMeta[]> {
    return [];
  }

  async loadSnapshot(): Promise<Buffer | null> {
    return null;
  }

  async loadLatestSnapshot(): Promise<{ meta: SnapshotMeta; data: Buffer } | null> {
    return null;
  }
}

export function createSnapshotStorage(config: ApiConfig): SnapshotStorage {
  switch (config.snapshotStorage) {
    case 'none':
      return new NoopSnapshotStorage();
    case 'local':
      return new LocalDiskSnapshotStorage(config.snapshotLocalDir, {
        signingKey: config.snapshotSigningKey,
      });
    case 'gcs':
      if (!config.snapshotGcsBucket) {
        throw new Error('SNAPSHOT_GCS_BUCKET is required when SNAPSHOT_STORAGE=gcs');
      }
      throw new Error(
        'GCS SnapshotStorage adapter is not bundled in the cloud-agnostic open-source core. ' +
          'Configure it in your deployment build or use SNAPSHOT_STORAGE=local.',
      );
    case 's3':
      if (!config.snapshotS3Bucket) {
        throw new Error('SNAPSHOT_S3_BUCKET is required when SNAPSHOT_STORAGE=s3');
      }
      throw new Error(
        'S3 SnapshotStorage adapter is not bundled in the cloud-agnostic open-source core. ' +
          'Configure it in your deployment build or use SNAPSHOT_STORAGE=local.',
      );
  }
}
