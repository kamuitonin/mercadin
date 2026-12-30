import Database from 'better-sqlite3';
import type { DbAdapter, DbTransaction, SqlRunResult, SqlValue } from './db.js';
import { AsyncMutex } from './mutex.js';

export class BetterSqlite3Adapter implements DbAdapter {
  private readonly filename: string;
  private db: Database.Database | null = null;
  private readonly mutex = new AsyncMutex();

  constructor(filename: string = ':memory:') {
    this.filename = filename;
  }

  async init(): Promise<void> {
    if (this.db) return;
    const db = new Database(this.filename);
    db.pragma('foreign_keys = ON');
    if (this.filename !== ':memory:') {
      db.pragma('journal_mode = WAL');
    }
    this.db = db;
  }

  private getDb(): Database.Database {
    if (!this.db) {
      throw new Error('BetterSqlite3Adapter is not initialized. Call init() first.');
    }
    return this.db;
  }

  private createTxHandle(db: Database.Database): DbTransaction {
    return {
      async query<T = Record<string, unknown>>(sql: string, params: SqlValue[] = []): Promise<T[]> {
        const stmt = db.prepare(sql);
        return stmt.all(...params) as T[];
      },
      async queryOne<T = Record<string, unknown>>(
        sql: string,
        params: SqlValue[] = [],
      ): Promise<T | null> {
        const stmt = db.prepare(sql);
        const row = stmt.get(...params) as T | undefined;
        return row ?? null;
      },
      async execute(sql: string, params: SqlValue[] = []): Promise<SqlRunResult> {
        const stmt = db.prepare(sql);
        const info = stmt.run(...params);
        return { changes: info.changes };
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
      return this.createTxHandle(this.getDb()).execute(sql, params);
    });
  }

  async exec(sql: string): Promise<void> {
    return this.mutex.runExclusive(async () => {
      await this.init();
      return this.createTxHandle(this.getDb()).exec(sql);
    });
  }

  async transaction<T>(fn: (tx: DbTransaction) => Promise<T>): Promise<T> {
    return this.mutex.runExclusive(async () => {
      await this.init();
      const db = this.getDb();
      const tx = this.createTxHandle(db);
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn(tx);
        db.exec('COMMIT');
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
        this.db.close();
        this.db = null;
      }
    });
  }
}
