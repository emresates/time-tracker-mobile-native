import { getRandomBytes } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { deleteDatabaseAsync, openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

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
  // 2: indexed virtual columns for time entries, so range queries and per-project/task totals never parse JSON
  // for every row. julianday() on a literal argument is deterministic, which SQLite allows in generated columns.
  async db => {
    const ms = (path: string) => `CAST(ROUND((julianday(json_extract(payload, '${path}')) - 2440587.5) * 86400000) AS INTEGER)`;
    await db.execAsync(`
      ALTER TABLE entities ADD COLUMN started_ms INTEGER GENERATED ALWAYS AS (CASE WHEN entity_type = 'TimeEntry' THEN ${ms('$.startedAt')} END) VIRTUAL;
      ALTER TABLE entities ADD COLUMN ended_ms INTEGER GENERATED ALWAYS AS (CASE WHEN entity_type = 'TimeEntry' THEN ${ms('$.endedAt')} END) VIRTUAL;
      ALTER TABLE entities ADD COLUMN project_ref TEXT GENERATED ALWAYS AS (CASE WHEN entity_type = 'TimeEntry' THEN json_extract(payload, '$.activity.projectId') END) VIRTUAL;
      ALTER TABLE entities ADD COLUMN task_ref TEXT GENERATED ALWAYS AS (CASE WHEN entity_type = 'TimeEntry' THEN json_extract(payload, '$.activity.projectTaskId') END) VIRTUAL;
      ALTER TABLE entities ADD COLUMN duration_s INTEGER GENERATED ALWAYS AS (CASE WHEN entity_type = 'TimeEntry' THEN json_extract(payload, '$.durationSeconds') END) VIRTUAL;
      DROP INDEX IF EXISTS entities_by_start;
      CREATE INDEX IF NOT EXISTS entries_by_start ON entities(owner_id, entity_type, deleted, started_ms);
      CREATE INDEX IF NOT EXISTS entries_by_end ON entities(owner_id, entity_type, deleted, ended_ms);
      CREATE INDEX IF NOT EXISTS entries_by_project ON entities(owner_id, entity_type, deleted, project_ref);
      CREATE INDEX IF NOT EXISTS entries_by_task ON entities(owner_id, entity_type, deleted, task_ref);
    `);
  },
  // 3: recurring planner series (RRULE subset as JSON) and per-occurrence exceptions (skip, time change, done).
  async db => {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS planner_series (
        owner_id TEXT NOT NULL,
        id TEXT NOT NULL,
        title TEXT NOT NULL,
        notes TEXT,
        start_date TEXT NOT NULL,
        start_minute INTEGER NOT NULL,
        duration_minutes INTEGER NOT NULL,
        rule TEXT NOT NULL,
        color TEXT,
        project_id TEXT,
        category_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (owner_id, id)
      );
      CREATE TABLE IF NOT EXISTS planner_exceptions (
        owner_id TEXT NOT NULL,
        series_id TEXT NOT NULL,
        date TEXT NOT NULL,
        skipped INTEGER NOT NULL DEFAULT 0,
        completed INTEGER NOT NULL DEFAULT 0,
        start_minute INTEGER,
        duration_minutes INTEGER,
        title TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (owner_id, series_id, date)
      );
    `);
  },
  // 4: planner data moved into the synced `entities` table (PlannerItem, PlannerSeries, PlannerOccurrence).
  // Indexed virtual columns keep day-window queries off JSON parsing. The old planner_* tables are only read once per
  // account to adopt rows created before the backend had a planner API (see features/planner/repository.ts).
  async db => {
    await db.execAsync(`
      ALTER TABLE entities ADD COLUMN plan_date TEXT GENERATED ALWAYS AS (CASE
        WHEN entity_type IN ('PlannerItem', 'PlannerOccurrence') THEN json_extract(payload, '$.data.date')
        WHEN entity_type = 'PlannerSeries' THEN json_extract(payload, '$.data.startDate') END) VIRTUAL;
      ALTER TABLE entities ADD COLUMN series_ref TEXT GENERATED ALWAYS AS (CASE
        WHEN entity_type = 'PlannerOccurrence' THEN json_extract(payload, '$.data.seriesId') END) VIRTUAL;
      CREATE INDEX IF NOT EXISTS planner_by_date ON entities(owner_id, entity_type, deleted, plan_date);
      CREATE INDEX IF NOT EXISTS occurrences_by_series ON entities(owner_id, entity_type, deleted, series_ref);
    `);
  },
];

/** The first release kept day plans in a separate file keyed by the account id. Carry them over once. */
async function importLegacyPlanner(db: SQLiteDatabase) {
  try {
    // Opening a missing database would create an empty file, so check first.
    if (!new File(Paths.document, 'SQLite', 'lifetracker-planner.db').exists) return;
    const legacy = await openDatabaseAsync('lifetracker-planner.db');
    const table = await legacy.getFirstAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'planner_items'");
    if (!table) {
      await legacy.closeAsync();
      await deleteDatabaseAsync('lifetracker-planner.db').catch(() => undefined);
      return;
    }
    const rows = await legacy.getAllAsync<{ owner: string; id: string; title: string; date: string; time: string; minutes: number; completed: number }>(
      'SELECT owner, id, title, date, time, minutes, completed FROM planner_items');
    await legacy.closeAsync();
    await deleteDatabaseAsync('lifetracker-planner.db').catch(() => undefined);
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

const plainName = 'lifetracker.db';
const secureName = 'lifetracker-secure.db';
const keyStorageKey = 'lifetracker-db-key-v1';

/** 256-bit database key, generated once and kept only in SecureStore (Keychain / Keystore). */
async function databaseKey() {
  const stored = await SecureStore.getItemAsync(keyStorageKey);
  if (stored && /^[0-9a-f]{64}$/.test(stored)) return stored;
  const key = Array.from(getRandomBytes(32), byte => byte.toString(16).padStart(2, '0')).join('');
  await SecureStore.setItemAsync(keyStorageKey, key);
  return key;
}

async function supportsCipher() {
  const probe = await openDatabaseAsync(':memory:');
  try {
    const row = await probe.getFirstAsync<{ cipher_version?: string }>('PRAGMA cipher_version');
    return !!row?.cipher_version;
  } catch {
    return false;
  } finally {
    await probe.closeAsync().catch(() => undefined);
  }
}

/**
 * Builds with SQLCipher (development and store builds, `useSQLCipher` in app.config.ts) store everything in an
 * encrypted file keyed from SecureStore; an existing plaintext database is exported into it once and deleted.
 * Expo Go has no SQLCipher, so it keeps using the plaintext file — data protection there relies on the OS sandbox.
 */
async function openStore() {
  if (!(await supportsCipher())) return { db: await openDatabaseAsync(plainName), encrypted: false, pragmaKey: null };
  const key = await databaseKey();
  const pragmaKey = `"x'${key}'"`;
  // Only look at the plaintext file if it exists: opening it would otherwise create an empty one.
  const plain = new File(Paths.document, 'SQLite', plainName).exists ? await openDatabaseAsync(plainName) : null;
  const legacy = plain ? await plain.getFirstAsync<{ total: number }>("SELECT COUNT(*) AS total FROM sqlite_master WHERE type = 'table'") : null;
  if (plain && legacy?.total) {
    const version = (await plain.getFirstAsync<{ user_version: number }>('PRAGMA user_version'))?.user_version ?? 0;
    const target = plain.databasePath.replace(/[^/]+$/, secureName);
    await plain.execAsync('PRAGMA wal_checkpoint(TRUNCATE);');
    await plain.runAsync(`ATTACH DATABASE ? AS encrypted KEY ${pragmaKey}`, target);
    await plain.execAsync(`SELECT sqlcipher_export('encrypted'); PRAGMA encrypted.user_version = ${version}; DETACH DATABASE encrypted;`);
  }
  if (plain) {
    await plain.closeAsync();
    await deleteDatabaseAsync(plainName).catch(() => undefined);
  }
  const db = await openDatabaseAsync(secureName);
  await db.execAsync(`PRAGMA key = ${pragmaKey};`);
  return { db, encrypted: true, pragmaKey };
}

/**
 * Two native connections write to the file (the main one and the one `exclusive` opens), so each waits for the other's
 * lock instead of failing at once with "database is locked" (SQLITE_BUSY), e.g. a sync running while the user saves.
 */
const BUSY_TIMEOUT_MS = 5000;

/** `PRAGMA key = …` for the encrypted store, null for plaintext. */
let keyPragma: string | null = null;

/**
 * Exclusive transaction on a dedicated connection (expo-sqlite opens a new native connection for it).
 * That connection does not inherit the SQLCipher key, so the key is applied first: `BEGIN` has not read the file yet.
 */
async function exclusive(db: SQLiteDatabase, work: (tx: SQLiteDatabase) => Promise<void>) {
  await db.withExclusiveTransactionAsync(async tx => {
    if (keyPragma) await tx.execAsync(`PRAGMA key = ${keyPragma};`);
    await tx.execAsync(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS};`);
    await work(tx);
  });
}

let encryptedStore = false;
/** Whether local data is encrypted at rest (shown in Settings → Data and sync). */
export const isDatabaseEncrypted = () => encryptedStore;

export function getDatabase() {
  return opening ??= (async () => {
    const { db, encrypted, pragmaKey } = await openStore();
    encryptedStore = encrypted;
    keyPragma = pragmaKey;
    await db.execAsync(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`);
    const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    let version = row?.user_version ?? 0;
    while (version < migrations.length) {
      await exclusive(db, async tx => {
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
    await exclusive(db, async tx => { result = await work(tx); });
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

/** Tables mirrored from the server: safe to delete because the server keeps the data. */
const syncedTables = ['entities', 'mutations', 'sync_state', 'timer_state'];
/** Per-account settings that only exist on this device and must survive a sign-out. */
// 'dayTemplates': templates saved before the template API, kept until adopted into the sync queue (planner/dayTemplates.ts).
const localOnlyKeys = ['onboarded', 'purposes', 'todayLayout', 'pomodoroConfig', 'notificationSettings', 'tour', 'dayTemplates'];

/** Pre-sync planner tables, adopted into `entities` when their account signs in (kept until then). */
export const legacyPlannerTables = ['planner_items', 'planner_series', 'planner_exceptions'];

/**
 * Removes an account's data from this device.
 * - `synced` (sign-out, session expiry): server-backed rows (including planner blocks) and caches go; device-only
 *   settings (Today layout, onboarding state) stay, scoped to the account and shown again only to that account.
 * - `everything` (account deletion): nothing of the account remains.
 */
export function wipeOwner(ownerId: string, scope: 'synced' | 'everything' = 'synced') {
  return writeTransaction(async tx => {
    for (const table of syncedTables) await tx.runAsync(`DELETE FROM ${table} WHERE owner_id = ?`, ownerId);
    if (scope === 'everything') {
      for (const table of legacyPlannerTables) await tx.runAsync(`DELETE FROM ${table} WHERE owner_id = ?`, ownerId);
      await tx.runAsync('DELETE FROM kv WHERE key LIKE ?', `user:${ownerId}:%`);
    } else {
      const keep = localOnlyKeys.map(name => `user:${ownerId}:${name}`);
      await tx.runAsync(`DELETE FROM kv WHERE key LIKE ? AND key NOT IN (${keep.map(() => '?').join(', ')})`, `user:${ownerId}:%`, ...keep);
    }
  });
}

/**
 * When another account signs in, server-backed data of previous accounts is removed (it can be downloaded again).
 * An account that still has unsent changes (its session expired before they were delivered) keeps its rows and keys,
 * so the changes go out when that account signs in again instead of being lost. Everything stays scoped to its owner
 * and is never shown to a different account.
 */
export function wipeOtherOwners(ownerId: string | null) {
  return writeTransaction(async tx => {
    const others = 'owner_id != ? AND owner_id NOT IN (SELECT DISTINCT owner_id FROM mutations WHERE owner_id != ?)';
    for (const table of syncedTables) await tx.runAsync(`DELETE FROM ${table} WHERE ${others}`, ownerId ?? '', ownerId ?? '');
    const pending = (await tx.getAllAsync<{ owner_id: string }>('SELECT DISTINCT owner_id FROM mutations WHERE owner_id != ?', ownerId ?? ''))
      .map(row => `user:${row.owner_id}:%`);
    const keep = [...localOnlyKeys.map(name => `user:%:${name}`), ...pending];
    await tx.runAsync(
      `DELETE FROM kv WHERE key LIKE 'user:%' AND key NOT LIKE ? ${keep.map(() => 'AND key NOT LIKE ?').join(' ')}`,
      `user:${ownerId ?? ''}:%`, ...keep);
  });
}

export const userKey = (ownerId: string, name: string) => `user:${ownerId}:${name}`;
