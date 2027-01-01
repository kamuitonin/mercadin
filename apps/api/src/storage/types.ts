export interface SnapshotMeta {
  id: string;
  createdAt: string;
  sizeBytes: number;
  sha256?: string;
  signature?: string;
}

export interface SnapshotStorage {
  readonly name: string;
  saveSnapshot(data: Buffer, label?: string): Promise<SnapshotMeta>;
  listSnapshots(): Promise<SnapshotMeta[]>;
  loadSnapshot(id: string): Promise<Buffer | null>;
  loadLatestSnapshot(): Promise<{ meta: SnapshotMeta; data: Buffer } | null>;
}
