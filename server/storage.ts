import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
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

export const CURRENT_SCHEMA_VERSION = 1;

/**
 * Storage contract prepared for seamless migration from atomic JSON files
 * to transactional SQLite WAL (via node:sqlite or better-sqlite3) in Linux distro builds.
 */
export function getDataDir(): string {
  return path.resolve(process.cwd(), 'data');
}

export function sha256Buffer(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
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
