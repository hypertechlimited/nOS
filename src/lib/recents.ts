import type { AppId, RecentFileEntry } from '../types/os';

const MAX_RECENTS = 12;

function storageKey(userId: string): string {
  return `nos-recent-files:${userId}`;
}

export function loadRecentFiles(userId: string): RecentFileEntry[] {
  if (typeof localStorage === 'undefined' || !userId) return [];
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey(userId)) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((r) => r && typeof r.path === 'string' && typeof r.appId === 'string');
  } catch {
    return [];
  }
}

export function recordRecentFile(userId: string, entry: { path: string; appId: AppId }): RecentFileEntry[] {
  if (typeof localStorage === 'undefined' || !userId || !entry.path) return [];
  const name = entry.path.split('/').pop() || entry.path;
  const current = loadRecentFiles(userId).filter((r) => r.path !== entry.path);
  const next: RecentFileEntry[] = [
    { path: entry.path, name, appId: entry.appId, openedAt: Date.now() },
    ...current,
  ].slice(0, MAX_RECENTS);
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(next));
  } catch {
    // ignore quota error
  }
  return next;
}

export function clearRecentFiles(userId: string): void {
  if (typeof localStorage === 'undefined' || !userId) return;
  localStorage.removeItem(storageKey(userId));
}
