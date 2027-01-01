import type { WrappedPwaPackage } from '../types/os';

const LEGACY_STORAGE_KEY = 'nos.wrappedPwas.v1';
const DB_NAME = 'nos_pwa_packages_v2';
const DB_VERSION = 1;
const STORE_META = 'packages';
const STORE_FILES = 'bundle_files';

export interface StoredBundleFile {
  key: string; // `${appId}::${relPath}`
  appId: string;
  path: string;
  mime: string;
  data: Uint8Array;
  size: number;
}

class PwaPackageStore {
  private listeners = new Set<() => void>();
  private cache: WrappedPwaPackage[] | null = null;
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private hydrated = false;

  private openDb(): Promise<IDBDatabase | null> {
    if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
      return Promise.resolve(null);
    }
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_META)) {
            db.createObjectStore(STORE_META, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(STORE_FILES)) {
            const files = db.createObjectStore(STORE_FILES, { keyPath: 'key' });
            files.createIndex('by_app', 'appId', { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return this.dbPromise;
  }

  private readLegacy(): WrappedPwaPackage[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private mirrorLegacyCompact(items: WrappedPwaPackage[]): void {
    if (typeof window === 'undefined') return;
    try {
      // Keep lightweight metadata mirror in localStorage so synchronous cold starts work instantaneously.
      // Large bundle assets stay exclusively in IndexedDB + server VFS bundle host.
      const compact = items.map((item) =>
        item.mode === 'bundle' ? { ...item, html: undefined } : item
      );
      window.localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // Ignore quota errors (IndexedDB holds full authoritative copy)
    }
  }

  private ensureCache(): WrappedPwaPackage[] {
    if (!this.cache) {
      this.cache = this.readLegacy();
      if (!this.hydrated) {
        this.hydrated = true;
        void this.hydrateFromIndexedDb();
      }
    }
    return this.cache;
  }

  private async hydrateFromIndexedDb(): Promise<void> {
    const db = await this.openDb();
    if (!db) return;
    try {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).getAll();
      const rows = await new Promise<WrappedPwaPackage[]>((resolve) => {
        req.onsuccess = () => resolve((req.result as WrappedPwaPackage[]) || []);
        req.onerror = () => resolve([]);
      });
      if (rows.length > 0) {
        this.cache = rows;
        this.emit();
      } else if (this.cache && this.cache.length > 0) {
        // One-time migration from legacy localStorage into IndexedDB
        const wtx = db.transaction(STORE_META, 'readwrite');
        const store = wtx.objectStore(STORE_META);
        for (const item of this.cache) store.put(item);
      }
    } catch {
      // Keep in-memory / legacy cache intact
    }
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  list(): WrappedPwaPackage[] {
    return [...this.ensureCache()].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  get(id: string): WrappedPwaPackage | undefined {
    return this.ensureCache().find((p) => p.id === id);
  }

  install(pkg: WrappedPwaPackage): WrappedPwaPackage {
    const items = [...this.ensureCache()];
    const next: WrappedPwaPackage = {
      ...pkg,
      format: pkg.format || (pkg.mode === 'bundle' ? 'nospkg/v2' : 'nospkg/v1'),
      updatedAt: Date.now(),
      installedAt: pkg.installedAt || Date.now(),
    };
    const idx = items.findIndex((p) => p.id === pkg.id);
    if (idx >= 0) items[idx] = next;
    else items.unshift(next);
    this.cache = items;
    this.mirrorLegacyCompact(items);
    void this.persistMeta(next);
    this.emit();
    return next;
  }

  private async persistMeta(pkg: WrappedPwaPackage): Promise<void> {
    const db = await this.openDb();
    if (!db) return;
    try {
      const tx = db.transaction(STORE_META, 'readwrite');
      tx.objectStore(STORE_META).put(pkg);
    } catch {
      // ignore
    }
  }

  uninstall(id: string): void {
    const items = this.ensureCache().filter((p) => p.id !== id);
    this.cache = items;
    this.mirrorLegacyCompact(items);
    void this.deletePackageAndFiles(id);
    this.emit();
  }

  private async deletePackageAndFiles(id: string): Promise<void> {
    const db = await this.openDb();
    if (!db) return;
    try {
      const tx = db.transaction([STORE_META, STORE_FILES], 'readwrite');
      tx.objectStore(STORE_META).delete(id);
      const index = tx.objectStore(STORE_FILES).index('by_app');
      const req = index.getAllKeys(id);
      req.onsuccess = () => {
        const fStore = tx.objectStore(STORE_FILES);
        for (const key of req.result || []) fStore.delete(key);
      };
    } catch {
      // ignore
    }
  }

  async putBundleFiles(
    appId: string,
    files: Array<{ path: string; mime: string; data: Uint8Array; size: number }>
  ): Promise<void> {
    const db = await this.openDb();
    if (!db) return;
    // Replace existing bundle files cleanly
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_FILES, 'readwrite');
      const store = tx.objectStore(STORE_FILES);
      const index = store.index('by_app');
      const keysReq = index.getAllKeys(appId);
      keysReq.onsuccess = () => {
        for (const key of keysReq.result || []) store.delete(key);
        for (const f of files) {
          const rec: StoredBundleFile = {
            key: `${appId}::${f.path}`,
            appId,
            path: f.path,
            mime: f.mime,
            data: f.data,
            size: f.size,
          };
          store.put(rec);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async getBundleFiles(appId: string): Promise<StoredBundleFile[]> {
    const db = await this.openDb();
    if (!db) return [];
    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_FILES, 'readonly');
        const index = tx.objectStore(STORE_FILES).index('by_app');
        const req = index.getAll(appId);
        req.onsuccess = () => resolve((req.result as StoredBundleFile[]) || []);
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export const pwaStore = new PwaPackageStore();
