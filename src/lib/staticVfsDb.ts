/**
 * IndexedDB-backed binary virtual filesystem for static / GitHub Pages offline mode.
 * Stores real ArrayBuffers for MP3, PNG, JPG, WEBP, GIF, and WebM exports without
 * TextDecoder corruption or localStorage's ~5 MB quota limits.
 */

import type { StorageUsageSummary, VfsEntry } from '../types/os';

export interface StaticVfsRecord {
  path: string;
  parent: string;
  name: string;
  isDirectory: boolean;
  bytes: ArrayBuffer;
  size: number;
  mtime: number;
  mime: string;
}

const DB_NAME = 'nos-static-vfs-v1';
const STORE_NAME = 'entries';
const DEFAULT_DIRS = [
  'home:/Desktop',
  'home:/Documents',
  'home:/Videos',
  'home:/Music',
  'home:/Pictures',
  'home:/.nos',
];

let dbPromise: Promise<IDBDatabase> | null = null;
let seeded = false;

function normalizeStaticPath(raw: string): string {
  const clean = (raw || 'home:/').replace(/\/+/g, '/').replace(/^home:\//, 'home:/');
  if (clean === 'home:' || clean === 'home:/') return 'home:/';
  return clean.replace(/\/+$/, '');
}

function splitParentName(normPath: string): { parent: string; name: string } {
  if (normPath === 'home:/') return { parent: '', name: 'home:' };
  const idx = normPath.lastIndexOf('/');
  if (idx <= 5) {
    return { parent: 'home:/', name: normPath.slice(6) };
  }
  return { parent: normPath.slice(0, idx), name: normPath.slice(idx + 1) };
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

// In-memory fallback for environments without IndexedDB (private browsing / tests)
const memoryStore = new Map<string, StaticVfsRecord>();

async function openDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return null;
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'path' });
          store.createIndex('parent', 'parent', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }).catch(() => {
      dbPromise = null;
      return null as unknown as IDBDatabase;
    });
  }
  const db = await dbPromise;
  if (!db) return null;
  if (!seeded) {
    seeded = true;
    await ensureDefaultDirs(db);
  }
  return db;
}

function toVfsEntry(rec: StaticVfsRecord): VfsEntry {
  return {
    name: rec.name,
    path: rec.path,
    isDirectory: rec.isDirectory,
    size: rec.size,
    mtime: rec.mtime,
    mime: rec.mime,
  };
}

async function putRecord(db: IDBDatabase | null, rec: StaticVfsRecord): Promise<void> {
  if (!db) {
    memoryStore.set(rec.path, rec);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(rec);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function getRecord(db: IDBDatabase | null, normPath: string): Promise<StaticVfsRecord | null> {
  if (!db) {
    return memoryStore.get(normPath) || null;
  }
  return new Promise<StaticVfsRecord | null>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(normPath);
    req.onsuccess = () => resolve((req.result as StaticVfsRecord) || null);
    req.onerror = () => reject(req.error);
  });
}

async function getAllRecords(db: IDBDatabase | null): Promise<StaticVfsRecord[]> {
  if (!db) {
    return Array.from(memoryStore.values());
  }
  return new Promise<StaticVfsRecord[]>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve((req.result as StaticVfsRecord[]) || []);
    req.onerror = () => reject(req.error);
  });
}

async function ensureDefaultDirs(db: IDBDatabase): Promise<void> {
  for (const dir of DEFAULT_DIRS) {
    const norm = normalizeStaticPath(dir);
    const existing = await getRecord(db, norm).catch(() => null);
    if (!existing) {
      const { parent, name } = splitParentName(norm);
      await putRecord(db, {
        path: norm,
        parent,
        name,
        isDirectory: true,
        bytes: new ArrayBuffer(0),
        size: 0,
        mtime: Date.now(),
        mime: 'inode/directory',
      }).catch(() => {});
    }
  }
}

async function ensureParentDirs(db: IDBDatabase | null, normPath: string): Promise<void> {
  const { parent } = splitParentName(normPath);
  if (!parent || parent === 'home:/') return;
  const rel = parent.replace(/^home:\//, '');
  const parts = rel.split('/').filter(Boolean);
  let acc = 'home:';
  for (const part of parts) {
    acc = `${acc}/${part}`;
    const existing = await getRecord(db, acc);
    if (!existing) {
      const info = splitParentName(acc);
      await putRecord(db, {
        path: acc,
        parent: info.parent,
        name: info.name,
        isDirectory: true,
        bytes: new ArrayBuffer(0),
        size: 0,
        mtime: Date.now(),
        mime: 'inode/directory',
      });
    }
  }
}

export async function staticVfsMkdir(dirPath: string): Promise<void> {
  const norm = normalizeStaticPath(dirPath);
  if (norm === 'home:/') return;
  const db = await openDb();
  await ensureParentDirs(db, norm);
  const existing = await getRecord(db, norm);
  if (!existing) {
    const { parent, name } = splitParentName(norm);
    await putRecord(db, {
      path: norm,
      parent,
      name,
      isDirectory: true,
      bytes: new ArrayBuffer(0),
      size: 0,
      mtime: Date.now(),
      mime: 'inode/directory',
    });
  }
}

export async function staticVfsWriteBuffer(filePath: string, buffer: ArrayBuffer, mime: string): Promise<void> {
  const norm = normalizeStaticPath(filePath);
  const db = await openDb();
  await ensureParentDirs(db, norm);
  const copy = buffer.slice(0);
  const { parent, name } = splitParentName(norm);
  await putRecord(db, {
    path: norm,
    parent,
    name,
    isDirectory: false,
    bytes: copy,
    size: copy.byteLength,
    mtime: Date.now(),
    mime,
  });
}

export async function staticVfsReadBuffer(filePath: string): Promise<ArrayBuffer | null> {
  const norm = normalizeStaticPath(filePath);
  const db = await openDb();
  const rec = await getRecord(db, norm);
  if (!rec || rec.isDirectory) return null;
  return rec.bytes.slice(0);
}

export async function staticVfsStat(targetPath: string): Promise<VfsEntry | null> {
  const norm = normalizeStaticPath(targetPath);
  if (norm === 'home:/') {
    return {
      name: 'home:',
      path: 'home:/',
      isDirectory: true,
      size: 0,
      mtime: Date.now(),
      mime: 'inode/directory',
    };
  }
  const db = await openDb();
  const rec = await getRecord(db, norm);
  return rec ? toVfsEntry(rec) : null;
}

export async function staticVfsList(dirPath: string): Promise<VfsEntry[]> {
  const norm = normalizeStaticPath(dirPath);
  const db = await openDb();
  const entries: VfsEntry[] = [];
  if (!db) {
    for (const rec of memoryStore.values()) {
      if (rec.parent === norm) entries.push(toVfsEntry(rec));
    }
  } else {
    const records = await new Promise<StaticVfsRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const idx = tx.objectStore(STORE_NAME).index('parent');
      const req = idx.getAll(norm);
      req.onsuccess = () => resolve((req.result as StaticVfsRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    for (const rec of records) entries.push(toVfsEntry(rec));
  }
  entries.sort((a, b) => (a.isDirectory !== b.isDirectory ? (a.isDirectory ? -1 : 1) : a.name.localeCompare(b.name)));
  return entries;
}

export async function staticVfsDelete(targetPath: string): Promise<void> {
  const norm = normalizeStaticPath(targetPath);
  const db = await openDb();
  const all = await getAllRecords(db);
  const prefix = norm === 'home:/' ? 'home:/' : `${norm}/`;
  const toRemove = all.filter((r) => r.path === norm || r.path.startsWith(prefix));
  if (!db) {
    for (const rec of toRemove) memoryStore.delete(rec.path);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const rec of toRemove) store.delete(rec.path);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function staticVfsSearch(baseDir: string, query: string, limit = 80): Promise<VfsEntry[]> {
  const norm = normalizeStaticPath(baseDir);
  const prefix = norm === 'home:/' ? 'home:/' : `${norm}/`;
  const needle = query.trim().toLowerCase();
  const db = await openDb();
  const all = await getAllRecords(db);
  const hits: VfsEntry[] = [];
  for (const rec of all) {
    if (hits.length >= limit) break;
    if (norm !== 'home:/' && !rec.path.startsWith(prefix)) continue;
    if (rec.name.startsWith('.nos') || rec.path.includes('/.nos/')) continue;
    if (!needle || rec.name.toLowerCase().includes(needle)) {
      hits.push(toVfsEntry(rec));
    }
  }
  return hits;
}

export async function staticVfsUsage(): Promise<StorageUsageSummary> {
  const db = await openDb();
  const all = await getAllRecords(db);
  let totalBytes = 0;
  let fileCount = 0;
  let dirCount = 0;
  const folderMap = new Map<string, { bytes: number; count: number }>();

  for (const rec of all) {
    if (rec.isDirectory) {
      dirCount += 1;
      continue;
    }
    fileCount += 1;
    totalBytes += rec.size;
    const rel = rec.path.replace(/^home:\//, '');
    const bucket = rel.includes('/') ? rel.split('/')[0] : '(root)';
    const cur = folderMap.get(bucket) || { bytes: 0, count: 0 };
    cur.bytes += rec.size;
    cur.count += 1;
    folderMap.set(bucket, cur);
  }

  return {
    totalBytes,
    fileCount,
    dirCount,
    breakdown: Array.from(folderMap.entries()).map(([folder, info]) => ({
      folder,
      bytes: info.bytes,
      files: info.count,
    })),
  };
}
