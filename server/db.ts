import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.ts';
import { logger } from './logger.ts';

interface Migration {
  version: number;
  name: string;
  sql: string;
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial_auth_and_workspaces',
    sql: `
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS refresh_tokens (
        token_hash TEXT PRIMARY KEY,
        family_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        revoked INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_refresh_user ON refresh_tokens(user_id);
      CREATE INDEX IF NOT EXISTS idx_refresh_family ON refresh_tokens(family_id);

      CREATE TABLE IF NOT EXISTS workspaces (
        user_id TEXT PRIMARY KEY,
        watchlist_json TEXT NOT NULL DEFAULT '[]',
        link_history_json TEXT NOT NULL DEFAULT '[]',
        checklist_json TEXT NOT NULL DEFAULT '[]',
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
    `,
  },
  {
    version: 2,
    name: 'shared_reports_and_retention',
    sql: `
      CREATE TABLE IF NOT EXISTS shared_reports (
        id TEXT PRIMARY KEY,
        report_json TEXT NOT NULL,
        redacted INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_shared_reports_exp ON shared_reports(expires_at);
    `,
  },
];

let dbInstance: DatabaseSync | null = null;

function openDatabase(): DatabaseSync {
  if (config.DATABASE_PATH !== ':memory:') {
    const dir = path.dirname(path.resolve(config.DATABASE_PATH));
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
  }
  const db = new DatabaseSync(config.DATABASE_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  return db;
}

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    dbInstance = openDatabase();
    runMigrations(dbInstance);
  }
  return dbInstance;
}

function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db.prepare('SELECT version FROM schema_migrations').all();
  const applied = new Set(appliedRows.map((r) => Number(r.version)));

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    db.exec('BEGIN;');
    try {
      db.exec(migration.sql);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        migration.version,
        migration.name,
        new Date().toISOString()
      );
      db.exec('COMMIT;');
      logger.info({ version: migration.version, name: migration.name }, 'Applied SQLite migration');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  // Enforce retention cleanup on startup
  pruneExpiredRecords(db);
}

export function pruneExpiredRecords(db: DatabaseSync = getDb()): void {
  const now = Date.now();
  db.prepare('DELETE FROM refresh_tokens WHERE expires_at <= ? OR revoked = 1').run(now);
  db.prepare('DELETE FROM shared_reports WHERE expires_at <= ?').run(now);
}

export function checkDatabaseReady(): boolean {
  try {
    const row = getDb().prepare('SELECT 1 AS ok').get();
    return Boolean(row && row.ok === 1);
  } catch {
    return false;
  }
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
