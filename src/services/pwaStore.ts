import type { WrappedPwaPackage } from '../types/os';

const STORAGE_KEY = 'nos.wrappedPwas.v1';

class PwaPackageStore {
  private listeners = new Set<() => void>();

  private readRaw(): WrappedPwaPackage[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private writeRaw(items: WrappedPwaPackage[]): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // Ignore quota errors
    }
    for (const fn of this.listeners) fn();
  }

  list(): WrappedPwaPackage[] {
    return this.readRaw().sort((a, b) => b.updatedAt - a.updatedAt);
  }

  get(id: string): WrappedPwaPackage | undefined {
    return this.readRaw().find((p) => p.id === id);
  }

  install(pkg: WrappedPwaPackage): WrappedPwaPackage {
    const items = this.readRaw();
    const next: WrappedPwaPackage = {
      ...pkg,
      updatedAt: Date.now(),
      installedAt: pkg.installedAt || Date.now(),
    };
    const idx = items.findIndex((p) => p.id === pkg.id);
    if (idx >= 0) items[idx] = next;
    else items.unshift(next);
    this.writeRaw(items);
    return next;
  }

  uninstall(id: string): void {
    const items = this.readRaw().filter((p) => p.id !== id);
    this.writeRaw(items);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export const pwaStore = new PwaPackageStore();
