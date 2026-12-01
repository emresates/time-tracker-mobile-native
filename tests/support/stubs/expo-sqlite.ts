// expo-sqlite async API backed by Node's built-in SQLite (same engine, so the app's real SQL is exercised).
import { DatabaseSync } from 'node:sqlite';

type Param = string | number | null | bigint | Uint8Array;
const clean = (params: unknown[]) => params.map(value => (value === undefined ? null : value)) as Param[];

export class SQLiteDatabase {
  private readonly db: DatabaseSync;
  readonly databasePath: string;
  constructor(db: DatabaseSync, databasePath = ':memory:') { this.db = db; this.databasePath = databasePath; }
  async execAsync(sql: string) { this.db.exec(sql); }
  async runAsync(sql: string, ...params: unknown[]) {
    const result = this.db.prepare(sql).run(...clean(params));
    return { lastInsertRowId: Number(result.lastInsertRowid), changes: Number(result.changes) };
  }
  async getFirstAsync<T>(sql: string, ...params: unknown[]) { return (this.db.prepare(sql).get(...clean(params)) ?? null) as T | null; }
  async getAllAsync<T>(sql: string, ...params: unknown[]) { return this.db.prepare(sql).all(...clean(params)) as T[]; }
  async withExclusiveTransactionAsync(work: (tx: SQLiteDatabase) => Promise<void>) {
    this.db.exec('BEGIN EXCLUSIVE');
    try { await work(this); this.db.exec('COMMIT'); } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  async closeAsync() { /* shared in-memory databases stay open for the test process */ }
}

const databases = new Map<string, SQLiteDatabase>();
export async function openDatabaseAsync(name: string) {
  if (name === 'lifetracker-planner.db') throw new Error('no legacy database in tests');
  let db = databases.get(name);
  if (!db) { db = new SQLiteDatabase(new DatabaseSync(':memory:')); databases.set(name, db); }
  return db;
}

export async function deleteDatabaseAsync(name: string) { databases.delete(name); }
