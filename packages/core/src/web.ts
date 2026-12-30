import initSqlJs, { type Database as SqlJsDatabase, type SqlJsStatic } from 'sql.js';
import type { DbAdapter, DbTransaction, SqlRunResult, SqlValue } from './db.js';
import { AsyncMutex } from './mutex.js';

export interface SqlJsAdapterOptions {
  dbName?: string;
  locateFile?: (file: string) => string;
  wasmBinary?: ArrayBuffer | Uint8Array;
}

const IDB_STORE_NAME = 'snapshots';
const IDB_SNAPSHOT_KEY = 'main';
const LS_FALLBACK_PREFIX = 'mercadin_idb_fallback_';

function getFallbackKey(dbName: string): string {
  return `${LS_FALLBACK_PREFIX}${dbName}`;
}

function uint8ToBase64(data: Uint8Array): string {
  if (typeof globalThis.btoa === 'function') {
    const chunkSize = 0x8000;
    const chunks: string[] = [];
    for (let i = 0; i < data.length; i += chunkSize) {
      const slice = data.subarray(i, i + chunkSize);
      chunks.push(String.fromCharCode.apply(null, Array.from(slice)));
    }
    return globalThis.btoa(chunks.join(''));
  }
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(data).toString('base64');
  }
  throw new Error('No base64 encoder available');
}

function base64ToUint8(base64: string): Uint8Array {
  if (typeof globalThis.atob === 'function') {
    const binary = globalThis.atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  throw new Error('No base64 decoder available');
}

function loadSnapshotFromLocalStorage(dbName: string): Uint8Array | null {
  try {
    if (typeof globalThis === 'undefined' || typeof globalThis.localStorage === 'undefined') {
      return null;
    }
    const raw = globalThis.localStorage.getItem(getFallbackKey(dbName));
    if (!raw) return null;
    return base64ToUint8(raw);
  } catch {
    return null;
  }
}

function saveSnapshotToLocalStorage(dbName: string, data: Uint8Array): void {
  try {
    if (typeof globalThis === 'undefined' || typeof globalThis.localStorage === 'undefined') {
      return;
    }
    globalThis.localStorage.setItem(getFallbackKey(dbName), uint8ToBase64(data));
  } catch {
    // Ignore storage quota or privacy-mode errors on file:// origins
  }
}

function deleteSnapshotFromLocalStorage(dbName: string): void {
  try {
    if (typeof globalThis === 'undefined' || typeof globalThis.localStorage === 'undefined') {
      return;
    }
    globalThis.localStorage.removeItem(getFallbackKey(dbName));
  } catch {
    // Ignore storage errors
  }
}

function hasIndexedDb(): boolean {
  try {
    return typeof globalThis !== 'undefined' && typeof globalThis.indexedDB !== 'undefined';
  } catch {
    return false;
  }
}

function openIdb(dbName: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    try {
      const request = globalThis.indexedDB.open(dbName, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
          db.createObjectStore(IDB_STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
    } catch (err) {
      reject(err);
    }
  });
}

async function loadSnapshotFromIdb(dbName: string): Promise<Uint8Array | null> {
  if (!hasIndexedDb()) {
    return loadSnapshotFromLocalStorage(dbName);
  }
  try {
    const idb = await openIdb(dbName);
    try {
      const result = await new Promise<Uint8Array | null>((resolve, reject) => {
        const tx = idb.transaction(IDB_STORE_NAME, 'readonly');
        const store = tx.objectStore(IDB_STORE_NAME);
        const req = store.get(IDB_SNAPSHOT_KEY);
        req.onsuccess = () => {
          const val = req.result;
          if (val instanceof Uint8Array) {
            resolve(val);
          } else if (val instanceof ArrayBuffer) {
            resolve(new Uint8Array(val));
          } else {
            resolve(null);
          }
        };
        req.onerror = () => reject(req.error ?? new Error('Failed to load snapshot from IndexedDB'));
      });
      return result ?? loadSnapshotFromLocalStorage(dbName);
    } finally {
      idb.close();
    }
  } catch {
    return loadSnapshotFromLocalStorage(dbName);
  }
}

async function saveSnapshotToIdb(dbName: string, data: Uint8Array): Promise<void> {
  if (!hasIndexedDb()) {
    saveSnapshotToLocalStorage(dbName, data);
    return;
  }
  try {
    const idb = await openIdb(dbName);
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = idb.transaction(IDB_STORE_NAME, 'readwrite');
        const store = tx.objectStore(IDB_STORE_NAME);
        const req = store.put(data, IDB_SNAPSHOT_KEY);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error ?? new Error('Failed to save snapshot to IndexedDB'));
      });
    } finally {
      idb.close();
    }
  } catch {
    saveSnapshotToLocalStorage(dbName, data);
  }
}

/**
 * Deletes the IndexedDB database storing a SqlJsAdapter snapshot (and any
 * localStorage fallback copy). Resolves cleanly even on restricted file:// origins.
 */
export async function deleteSqlJsDatabase(dbName: string): Promise<void> {
  deleteSnapshotFromLocalStorage(dbName);
  if (!hasIndexedDb()) return;
  try {
    await new Promise<void>((resolve) => {
      try {
        const request = globalThis.indexedDB.deleteDatabase(dbName);
        request.onsuccess = () => resolve();
        request.onerror = () => resolve();
        request.onblocked = () => resolve();
      } catch {
        resolve();
      }
    });
  } catch {
    // Never fail deletion on restricted origins
  }
}

/**
 * Browser-compatible SQLite adapter powered by sql.js (WASM) with automatic
 * IndexedDB snapshot persistence. Requires NO COOP/COEP headers or OPFS.
 */
export class SqlJsAdapter implements DbAdapter {
  private readonly dbName: string;
  private readonly locateFile?: (file: string) => string;
  private readonly wasmBinary?: ArrayBuffer | Uint8Array;
  private SQL: SqlJsStatic | null = null;
  private db: SqlJsDatabase | null = null;
  private readonly mutex = new AsyncMutex();
  private initPromise: Promise<void> | null = null;

  constructor(options: SqlJsAdapterOptions = {}) {
    this.dbName = options.dbName ?? 'mercadin-pos';
    this.locateFile = options.locateFile;
    this.wasmBinary = options.wasmBinary;
  }

  async init(): Promise<void> {
    if (this.db) return;
    if (!this.initPromise) {
      this.initPromise = this.doInit().catch((err) => {
        this.initPromise = null;
        throw err;
      });
    }
    return this.initPromise;
  }

  private async doInit(): Promise<void> {
    const config: { locateFile?: (file: string) => string; wasmBinary?: ArrayBuffer } = {};
    if (this.wasmBinary) {
      if (this.wasmBinary instanceof Uint8Array) {
        const sliced = this.wasmBinary.buffer.slice(
          this.wasmBinary.byteOffset,
          this.wasmBinary.byteOffset + this.wasmBinary.byteLength,
        );
        config.wasmBinary = sliced as ArrayBuffer;
      } else {
        config.wasmBinary = this.wasmBinary;
      }
    } else if (this.locateFile) {
      config.locateFile = this.locateFile;
    }

    this.SQL = await initSqlJs(
      config.wasmBinary || config.locateFile ? config : undefined,
    );
    const snapshot = await loadSnapshotFromIdb(this.dbName);
    this.db = snapshot ? new this.SQL.Database(snapshot) : new this.SQL.Database();
    this.db.run('PRAGMA foreign_keys = ON');
  }

  private getDb(): SqlJsDatabase {
    if (!this.db) {
      throw new Error('SqlJsAdapter is not initialized. Call init() first.');
    }
    return this.db;
  }

  private async persist(): Promise<void> {
    if (!this.db) return;
    const exported = this.db.export();
    await saveSnapshotToIdb(this.dbName, exported);
  }

  private createTxHandle(db: SqlJsDatabase): DbTransaction {
    return {
      async query<T = Record<string, unknown>>(sql: string, params: SqlValue[] = []): Promise<T[]> {
        const stmt = db.prepare(sql);
        try {
          if (params.length > 0) {
            stmt.bind(params);
          }
          const rows: T[] = [];
          while (stmt.step()) {
            rows.push(stmt.getAsObject() as T);
          }
          return rows;
        } finally {
          stmt.free();
        }
      },
      async queryOne<T = Record<string, unknown>>(
        sql: string,
        params: SqlValue[] = [],
      ): Promise<T | null> {
        const stmt = db.prepare(sql);
        try {
          if (params.length > 0) {
            stmt.bind(params);
          }
          if (stmt.step()) {
            return stmt.getAsObject() as T;
          }
          return null;
        } finally {
          stmt.free();
        }
      },
      async execute(sql: string, params: SqlValue[] = []): Promise<SqlRunResult> {
        db.run(sql, params);
        return { changes: db.getRowsModified() };
      },
      async exec(sql: string): Promise<void> {
        db.exec(sql);
      },
    };
  }

  async query<T = Record<string, unknown>>(sql: string, params: SqlValue[] = []): Promise<T[]> {
    return this.mutex.runExclusive(async () => {
      await this.init();
      return this.createTxHandle(this.getDb()).query<T>(sql, params);
    });
  }

  async queryOne<T = Record<string, unknown>>(
    sql: string,
    params: SqlValue[] = [],
  ): Promise<T | null> {
    return this.mutex.runExclusive(async () => {
      await this.init();
      return this.createTxHandle(this.getDb()).queryOne<T>(sql, params);
    });
  }

  async execute(sql: string, params: SqlValue[] = []): Promise<SqlRunResult> {
    return this.mutex.runExclusive(async () => {
      await this.init();
      const result = await this.createTxHandle(this.getDb()).execute(sql, params);
      await this.persist();
      return result;
    });
  }

  async exec(sql: string): Promise<void> {
    return this.mutex.runExclusive(async () => {
      await this.init();
      await this.createTxHandle(this.getDb()).exec(sql);
      await this.persist();
    });
  }

  async transaction<T>(fn: (tx: DbTransaction) => Promise<T>): Promise<T> {
    return this.mutex.runExclusive(async () => {
      await this.init();
      const db = this.getDb();
      const tx = this.createTxHandle(db);
      db.exec('BEGIN TRANSACTION');
      try {
        const result = await fn(tx);
        db.exec('COMMIT');
        await this.persist();
        return result;
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // Ignore rollback error if transaction already closed
        }
        throw err;
      }
    });
  }

  async close(): Promise<void> {
    return this.mutex.runExclusive(async () => {
      if (this.db) {
        await this.persist();
        this.db.close();
        this.db = null;
        this.initPromise = null;
      }
    });
  }
}
