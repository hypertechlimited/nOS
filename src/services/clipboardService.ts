import type { ClipboardEntry } from '../types/os';
import { nativeKernel } from './kernel';
import { privacyMonitor } from './privacyMonitor';

const STORAGE_KEY = 'nos:clipboard:v1';
const MAX_ENTRIES = 30;

class ClipboardService {
  private entries: ClipboardEntry[] = [];
  private listeners = new Set<() => void>();

  constructor() {
    this.entries = this.load();
    this.syncKernelDetail();
    nativeKernel.registerHooks('clipboardd', {
      onRestart: () => {
        this.entries = this.load();
        this.syncKernelDetail();
        this.emit();
      },
    });
  }

  private load(): ClipboardEntry[] {
    if (typeof localStorage === 'undefined') return [];
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      return raw.filter((item) => item && typeof item.id === 'string' && typeof item.text === 'string');
    } catch {
      return [];
    }
  }

  private persist(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.entries));
    } catch {
      // ignore quota error
    }
  }

  private syncKernelDetail(): void {
    nativeKernel.updateStatus('clipboardd', 'running', `${this.entries.length} stored item(s)`);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getEntries(): ClipboardEntry[] {
    return this.entries;
  }

  async copyText(text: string, source = 'nOS'): Promise<void> {
    const clean = String(text);
    if (!clean) return;
    if (privacyMonitor.isBlocked('clipboard')) {
      privacyMonitor.recordBlockedAttempt('clipboard', source, 'Clipboard write blocked by Security policy');
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(clean).catch(() => {});
    }
    this.recordText(clean, source);
  }

  recordText(text: string, source = 'nOS'): void {
    const clean = String(text);
    if (!clean.trim()) return;
    if (privacyMonitor.isBlocked('clipboard')) {
      privacyMonitor.recordBlockedAttempt('clipboard', source, 'Clipboard capture blocked by Security policy');
      return;
    }
    privacyMonitor.recordPulse('clipboard', source, `Copied ${clean.length} chars`, 2200);
    const existing = this.entries.find((e) => e.text === clean);
    const entry: ClipboardEntry = {
      id: existing?.id || `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text: clean.slice(0, 12_000),
      source,
      createdAt: Date.now(),
      pinned: existing?.pinned ?? false,
    };
    const rest = this.entries.filter((e) => e.text !== clean);
    const merged = [entry, ...rest];
    const pinned = merged.filter((e) => e.pinned);
    const unpinned = merged.filter((e) => !e.pinned).slice(0, Math.max(5, MAX_ENTRIES - pinned.length));
    this.entries = [...pinned, ...unpinned].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt - a.createdAt);
    this.persist();
    this.syncKernelDetail();
    this.emit();
  }

  togglePin(id: string): void {
    this.entries = this.entries
      .map((e) => (e.id === id ? { ...e, pinned: !e.pinned } : e))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt - a.createdAt);
    this.persist();
    this.emit();
  }

  remove(id: string): void {
    this.entries = this.entries.filter((e) => e.id !== id);
    this.persist();
    this.syncKernelDetail();
    this.emit();
  }

  clear(keepPinned = true): void {
    this.entries = keepPinned ? this.entries.filter((e) => e.pinned) : [];
    this.persist();
    this.syncKernelDetail();
    this.emit();
  }
}

export const clipboardService = new ClipboardService();
