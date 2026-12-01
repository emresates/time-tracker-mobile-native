import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

/**
 * Single local database. Every user-owned row carries `owner_id` (the account id from the access token),
 * so data from one account is never visible to another and can be wiped per account.
 * Migrations are append-only and tracked with PRAGMA user_version.
 */
const migrations: ((db: SQLiteDatabase) => Promise<void>)[] = [
  async db => {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS kv (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS entities (
        owner_id TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        id TEXT NOT NULL,
        server_version INTEGER NOT NULL DEFAULT 0,
        payload TEXT NOT NULL,
        server_payload TEXT,
        pending INTEGER NOT NULL DEFAULT 0,
        deleted INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (owner_id, entity_type, id)
      );
      CREATE INDEX IF NOT EXISTS entities_by_type ON entities(owner_id, entity_type, deleted);
      CREATE INDEX IF NOT EXISTS entities_by_start ON entities(owner_id, entity_type, json_extract(payload, '$.startedAt'));

      CREATE TABLE IF NOT EXISTS mutations (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id TEXT NOT NULL,
        mutation_id TEXT NOT NULL UNIQUE,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        operation TEXT NOT NULL,
        base_version INTEGER NOT NULL,
        payload TEXT,
        client_timestamp TEXT NOT NULL,
        state TEXT NOT NULL DEFAULT 'pending',
        sent INTEGER NOT NULL DEFAULT 0,
        attempts INTEGER NOT NULL DEFAULT 0,
        error_code TEXT,
        error_detail TEXT
      );
      CREATE INDEX IF NOT EXISTS mutations_by_owner ON mutations(owner_id, state, seq);
      CREATE INDEX IF NOT EXISTS mutations_by_entity ON mutations(owner_id, entity_id);

      CREATE TABLE IF NOT EXISTS sync_state (
        owner_id TEXT PRIMARY KEY NOT NULL,
        cursor INTEGER,
        last_synced_at TEXT
      );

      CREATE TABLE IF NOT EXISTS timer_state (
        owner_id TEXT PRIMARY KEY NOT NULL,
        payload TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS planner_items (
        owner_id TEXT NOT NULL,
        id TEXT NOT NULL,
        title TEXT NOT NULL,
        notes TEXT,
        date TEXT NOT NULL,
        start_minute INTEGER NOT NULL,
        duration_minutes INTEGER NOT NULL,
        color TEXT,
        project_id TEXT,
        category_id TEXT,
        completed INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (owner_id, id)
      );
      CREATE INDEX IF NOT EXISTS planner_by_day ON planner_items(owner_id, date, start_minute);
    `);
    await importLegacyPlanner(db);
  },
];

/** The first release kept day plans in a separate file keyed by the account id. Carry them over once. */
async function importLegacyPlanner(db: SQLiteDatabase) {
  try {
    const legacy = await openDatabaseAsync('lifetracker-planner.db');
    const table = await legacy.getFirstAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'planner_items'");
    if (!table) { await legacy.closeAsync(); return; }
    const rows = await legacy.getAllAsync<{ owner: string; id: string; title: string; date: string; time: string; minutes: number; completed: number }>(
      'SELECT owner, id, title, date, time, minutes, completed FROM planner_items');
    await legacy.closeAsync();
    const now = new Date().toISOString();
    for (const row of rows) {
      const [hour, minute] = row.time.split(':').map(Number);
      if (!Number.isFinite(hour) || !Number.isFinite(minute)) continue;
      await db.runAsync(
        `INSERT OR IGNORE INTO planner_items
          (owner_id, id, title, date, start_minute, duration_minutes, completed, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        row.owner, row.id, row.title, row.date, hour * 60 + minute, Math.max(5, row.minutes), row.completed ? 1 : 0, now, now);
    }
  } catch {
    // The legacy file does not exist on fresh installs.
  }
}

let opening: Promise<SQLiteDatabase> | undefined;

export function getDatabase() {
  return opening ??= (async () => {
    const db = await openDatabaseAsync('lifetracker.db');
    await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    let version = row?.user_version ?? 0;
    while (version < migrations.length) {
      await db.withExclusiveTransactionAsync(async tx => {
        await migrations[version](tx);
        await tx.execAsync(`PRAGMA user_version = ${version + 1}`);
      });
      version += 1;
    }
    return db;
  })().catch((error: unknown) => {
    opening = undefined;
    throw error;
  });
}

/** Serializes write transactions issued from JS so they never interleave. */
let writeChain: Promise<unknown> = Promise.resolve();
export function writeTransaction<T>(work: (db: SQLiteDatabase) => Promise<T>): Promise<T> {
  const next = writeChain.then(async () => {
    const db = await getDatabase();
    let result!: T;
    await db.withExclusiveTransactionAsync(async tx => { result = await work(tx); });
    return result;
  });
  writeChain = next.catch(() => undefined);
  return next;
}

export async function kvGet(key: string) {
  const db = await getDatabase();
  return (await db.getFirstAsync<{ value: string }>('SELECT value FROM kv WHERE key = ?', key))?.value ?? null;
}

export async function kvSet(key: string, value: string | null) {
  const db = await getDatabase();
  if (value === null) await db.runAsync('DELETE FROM kv WHERE key = ?', key);
  else await db.runAsync('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
}

export async function kvGetJson<T>(key: string): Promise<T | null> {
  const value = await kvGet(key);
  if (!value) return null;
  try { return JSON.parse(value) as T; } catch { return null; }
}

export const kvSetJson = (key: string, value: unknown) => kvSet(key, JSON.stringify(value));

/** Removes every row that belongs to an account. Used on logout, account deletion and account switching. */
export function wipeOwner(ownerId: string) {
  return writeTransaction(async tx => {
    for (const table of ['entities', 'mutations', 'sync_state', 'timer_state', 'planner_items']) {
      await tx.runAsync(`DELETE FROM ${table} WHERE owner_id = ?`, ownerId);
    }
    await tx.runAsync("DELETE FROM kv WHERE key LIKE ?", `user:${ownerId}:%`);
  });
}

/** Wipes local data for any account other than the current one (protects against leftovers after a crash mid-logout). */
export function wipeOtherOwners(ownerId: string | null) {
  return writeTransaction(async tx => {
    for (const table of ['entities', 'mutations', 'sync_state', 'timer_state', 'planner_items']) {
      await tx.runAsync(`DELETE FROM ${table} WHERE owner_id != ?`, ownerId ?? '');
    }
    await tx.runAsync("DELETE FROM kv WHERE key LIKE 'user:%' AND key NOT LIKE ?", `user:${ownerId ?? ''}:%`);
  });
}

export const userKey = (ownerId: string, name: string) => `user:${ownerId}:${name}`;
