export type SqlValue = string | number | null | Uint8Array;

export interface SqlRunResult {
  changes: number;
}

export interface DbTransaction {
  query<T = Record<string, unknown>>(sql: string, params?: SqlValue[]): Promise<T[]>;
  queryOne<T = Record<string, unknown>>(sql: string, params?: SqlValue[]): Promise<T | null>;
  execute(sql: string, params?: SqlValue[]): Promise<SqlRunResult>;
  exec(sql: string): Promise<void>;
}

/**
 * Fully async SQLite database adapter interface shared between Node
 * (better-sqlite3) and Web (sql.js + IndexedDB snapshot persistence).
 */
export interface DbAdapter extends DbTransaction {
  init(): Promise<void>;
  transaction<T>(fn: (tx: DbTransaction) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
