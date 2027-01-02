import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { atomicWriteFile } from './security.ts';

export interface SchemaMigrationRecord {
  version: number;
  name: string;
  appliedAt: string;
  checksum: string;
}

export interface StorageBackupManifest {
  version: number;
  createdAt: string;
  dataDir: string;
  files: Array<{
    relPath: string;
    bytes: number;
    sha256: string;
  }>;
  schemaVersion: number;
}

export interface SqliteJournalStats {
  enabled: boolean;
  dbPath: string;
  journalMode: string;
  synchronous: string;
  pageSize: number;
  pageCount: number;
  schemaVersion: number;
  kvCount: number;
  telemetryCount: number;
  dbBytes: number;
  walBytes: number;
}

export const CURRENT_SCHEMA_VERSION = 2;

export function getDataDir(): string {
  return path.resolve(process.cwd(), 'data');
}

export function sha256Buffer(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/**
 * Transactional SQLite WAL storage engine backed by Node 22's built-in `node:sqlite`.
 * Enforces WAL journaling, NORMAL sync, MEMORY temp_store, and parameterized statements.
 */
export class SqliteWalStore {
  readonly dbPath: string;
  private db: DatabaseSync;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.configurePragmas();
    this.migrate();
  }

  private configurePragmas(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA temp_store = MEMORY;
      PRAGMA busy_timeout = 5000;
      PRAGMA foreign_keys = ON;
    `);
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        checksum TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS kv_store (
        namespace TEXT NOT NULL,
        key TEXT NOT NULL,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (namespace, key)
      );
      CREATE TABLE IF NOT EXISTS telemetry_ring (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts INTEGER NOT NULL,
        cpu_pct REAL NOT NULL,
        ram_pct REAL NOT NULL,
        rss_bytes INTEGER NOT NULL,
        source TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_telemetry_ts ON telemetry_ring(ts);
    `);

    const migrations: Array<{ version: number; name: string }> = [
      { version: 1, name: 'init_json_compatible_ledger' },
      { version: 2, name: 'sqlite_wal_kv_and_telemetry_ring' },
    ];
    const hasStmt = this.db.prepare('SELECT version FROM schema_migrations WHERE version = ?');
    const insertStmt = this.db.prepare(
      'INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)'
    );

    for (const m of migrations) {
      const existing = hasStmt.get(m.version) as { version?: number } | undefined;
      if (!existing) {
        const checksum = sha256Buffer(Buffer.from(`${m.version}:${m.name}`, 'utf8'));
        insertStmt.run(m.version, m.name, checksum, new Date().toISOString());
      }
    }
  }

  listMigrations(): SchemaMigrationRecord[] {
    const rows = this.db
      .prepare('SELECT version, name, checksum, applied_at FROM schema_migrations ORDER BY version ASC')
      .all() as Array<{ version: number; name: string; checksum: string; applied_at: string }>;
    return rows.map((r) => ({
      version: Number(r.version),
      name: String(r.name),
      checksum: String(r.checksum),
      appliedAt: String(r.applied_at),
    }));
  }

  setKv<T>(namespace: string, key: string, value: T): void {
    const ns = String(namespace || '').trim().slice(0, 64);
    const k = String(key || '').trim().slice(0, 160);
    if (!ns || !k) throw new Error('Invalid namespace or key.');
    const serialized = JSON.stringify(value);
    this.db
      .prepare(
        `INSERT INTO kv_store (namespace, key, value_json, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(namespace, key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at = excluded.updated_at`
      )
      .run(ns, k, serialized, Date.now());
  }

  getKv<T>(namespace: string, key: string): T | null {
    const row = this.db
      .prepare('SELECT value_json FROM kv_store WHERE namespace = ? AND key = ?')
      .get(namespace, key) as { value_json?: string } | undefined;
    if (!row || typeof row.value_json !== 'string') return null;
    try {
      return JSON.parse(row.value_json) as T;
    } catch {
      return null;
    }
  }

  deleteKv(namespace: string, key: string): boolean {
    const info = this.db
      .prepare('DELETE FROM kv_store WHERE namespace = ? AND key = ?')
      .run(namespace, key);
    return Number(info.changes || 0) > 0;
  }

  listKvKeys(namespace: string): string[] {
    const rows = this.db
      .prepare('SELECT key FROM kv_store WHERE namespace = ? ORDER BY key ASC')
      .all(namespace) as Array<{ key: string }>;
    return rows.map((r) => String(r.key));
  }

  appendTelemetrySample(sample: {
    ts: number;
    cpuPct: number;
    ramPct: number;
    rssBytes: number;
    source: string;
  }): void {
    this.db
      .prepare(
        'INSERT INTO telemetry_ring (ts, cpu_pct, ram_pct, rss_bytes, source) VALUES (?, ?, ?, ?, ?)'
      )
      .run(sample.ts, sample.cpuPct, sample.ramPct, sample.rssBytes, sample.source.slice(0, 32));

    // Keep bounded ring of last 720 samples (~24 min at 2s)
    this.db
      .prepare(
        'DELETE FROM telemetry_ring WHERE id < COALESCE((SELECT MAX(id) FROM telemetry_ring), 0) - 720'
      )
      .run();
  }

  getRecentTelemetry(limit = 60): Array<{
    ts: number;
    cpuPct: number;
    ramPct: number;
    rssBytes: number;
    source: string;
  }> {
    const safeLimit = Math.max(1, Math.min(360, Math.trunc(limit)));
    const rows = this.db
      .prepare(
        'SELECT ts, cpu_pct, ram_pct, rss_bytes, source FROM telemetry_ring ORDER BY id DESC LIMIT ?'
      )
      .all(safeLimit) as Array<{
      ts: number;
      cpu_pct: number;
      ram_pct: number;
      rss_bytes: number;
      source: string;
    }>;
    return rows.reverse().map((r) => ({
      ts: Number(r.ts),
      cpuPct: Number(r.cpu_pct),
      ramPct: Number(r.ram_pct),
      rssBytes: Number(r.rss_bytes),
      source: String(r.source),
    }));
  }

  checkpointWal(): void {
    this.db.exec('PRAGMA wal_checkpoint(PASSIVE);');
  }

  getStats(): SqliteJournalStats {
    const jm = this.db.prepare('PRAGMA journal_mode').get() as { journal_mode?: string } | undefined;
    const sync = this.db.prepare('PRAGMA synchronous').get() as { synchronous?: number } | undefined;
    const ps = this.db.prepare('PRAGMA page_size').get() as { page_size?: number } | undefined;
    const pc = this.db.prepare('PRAGMA page_count').get() as { page_count?: number } | undefined;
    const kv = this.db.prepare('SELECT COUNT(*) AS cnt FROM kv_store').get() as { cnt?: number } | undefined;
    const tel = this.db.prepare('SELECT COUNT(*) AS cnt FROM telemetry_ring').get() as { cnt?: number } | undefined;
    const ver = this.db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as { v?: number } | undefined;

    let dbBytes = 0;
    let walBytes = 0;
    if (this.dbPath !== ':memory:') {
      try {
        dbBytes = fs.statSync(this.dbPath).size;
      } catch {
        dbBytes = 0;
      }
      try {
        walBytes = fs.statSync(`${this.dbPath}-wal`).size;
      } catch {
        walBytes = 0;
      }
    }

    return {
      enabled: true,
      dbPath: this.dbPath,
      journalMode: String(jm?.journal_mode || 'wal'),
      synchronous: sync?.synchronous === 1 ? 'NORMAL' : String(sync?.synchronous ?? '1'),
      pageSize: Number(ps?.page_size || 4096),
      pageCount: Number(pc?.page_count || 0),
      schemaVersion: Number(ver?.v || CURRENT_SCHEMA_VERSION),
      kvCount: Number(kv?.cnt || 0),
      telemetryCount: Number(tel?.cnt || 0),
      dbBytes,
      walBytes,
    };
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      // ignore close errors
    }
  }
}

let defaultStore: SqliteWalStore | null = null;

export function getDefaultSqliteStore(dataDir = getDataDir()): SqliteWalStore {
  if (!defaultStore) {
    defaultStore = new SqliteWalStore(path.join(dataDir, 'nos-system.db'));
  }
  return defaultStore;
}

export function getSqliteStorageStatus(): SqliteJournalStats {
  try {
    return getDefaultSqliteStore().getStats();
  } catch {
    return {
      enabled: false,
      dbPath: path.join(getDataDir(), 'nos-system.db'),
      journalMode: 'unavailable',
      synchronous: 'unavailable',
      pageSize: 0,
      pageCount: 0,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      kvCount: 0,
      telemetryCount: 0,
      dbBytes: 0,
      walBytes: 0,
    };
  }
}

export function loadMigrationLedger(dataDir = getDataDir()): SchemaMigrationRecord[] {
  const ledgerPath = path.join(dataDir, 'schema_migrations.json');
  try {
    if (!fs.existsSync(ledgerPath)) return [];
    const parsed = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
    return Array.isArray(parsed) ? (parsed as SchemaMigrationRecord[]) : [];
  } catch {
    return [];
  }
}

export function recordMigration(
  record: Omit<SchemaMigrationRecord, 'appliedAt'>,
  dataDir = getDataDir()
): SchemaMigrationRecord[] {
  const ledger = loadMigrationLedger(dataDir);
  if (ledger.some((m) => m.version === record.version)) {
    return ledger;
  }
  const next: SchemaMigrationRecord[] = [
    ...ledger,
    { ...record, appliedAt: new Date().toISOString() },
  ].sort((a, b) => a.version - b.version);
  fs.mkdirSync(dataDir, { recursive: true });
  atomicWriteFile(path.join(dataDir, 'schema_migrations.json'), JSON.stringify(next, null, 2));
  return next;
}

export function createDataBackupManifest(
  dataDir = getDataDir(),
  backupOutDir?: string
): StorageBackupManifest {
  const files: StorageBackupManifest['files'] = [];
  if (fs.existsSync(dataDir)) {
    const walk = (dir: string, prefix = '') => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '.session-secret') continue;
        const full = path.join(dir, entry.name);
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          walk(full, rel);
        } else if (entry.isFile()) {
          const buf = fs.readFileSync(full);
          files.push({ relPath: rel, bytes: buf.length, sha256: sha256Buffer(buf) });
          if (backupOutDir) {
            const dest = path.join(backupOutDir, rel);
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            fs.copyFileSync(full, dest);
          }
        }
      }
    };
    walk(dataDir);
  }
  const ledger = loadMigrationLedger(dataDir);
  const schemaVersion = ledger.length > 0 ? Math.max(...ledger.map((m) => m.version)) : CURRENT_SCHEMA_VERSION;
  const manifest: StorageBackupManifest = {
    version: 1,
    createdAt: new Date().toISOString(),
    dataDir: path.basename(dataDir),
    files: files.sort((a, b) => a.relPath.localeCompare(b.relPath)),
    schemaVersion,
  };
  if (backupOutDir) {
    fs.mkdirSync(backupOutDir, { recursive: true });
    atomicWriteFile(path.join(backupOutDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  }
  return manifest;
}

export function verifyBackupManifest(backupDir: string): {
  ok: boolean;
  checked: number;
  errors: string[];
} {
  const errors: string[] = [];
  const manifestPath = path.join(backupDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    return { ok: false, checked: 0, errors: ['Missing manifest.json'] };
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as StorageBackupManifest;
  let checked = 0;
  for (const item of manifest.files || []) {
    const filePath = path.resolve(backupDir, item.relPath);
    if (!filePath.startsWith(path.resolve(backupDir) + path.sep)) {
      errors.push(`Path escape rejected: ${item.relPath}`);
      continue;
    }
    if (!fs.existsSync(filePath)) {
      errors.push(`Missing file: ${item.relPath}`);
      continue;
    }
    const buf = fs.readFileSync(filePath);
    if (buf.length !== item.bytes) {
      errors.push(`Size mismatch for ${item.relPath}: expected ${item.bytes}, got ${buf.length}`);
      continue;
    }
    const digest = sha256Buffer(buf);
    if (digest !== item.sha256) {
      errors.push(`SHA-256 mismatch for ${item.relPath}`);
      continue;
    }
    checked += 1;
  }
  return { ok: errors.length === 0, checked, errors };
}
