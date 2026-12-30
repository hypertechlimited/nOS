import { apiFetch, ApiError } from './api';
import { isStaticMode } from './staticMode';
import {
  staticVfsDelete,
  staticVfsList,
  staticVfsMkdir,
  staticVfsReadBuffer,
  staticVfsSearch,
  staticVfsStat,
  staticVfsUsage,
  staticVfsWriteBuffer,
} from './staticVfsDb';
import { eventBus } from '../services/eventBus';
import type { SnapshotManifest, StorageUsageSummary, TrashEntry, VfsEntry } from '../types/os';

function emitVfsEvent(action: string, summary: string, meta?: Record<string, unknown>, level: 'info' | 'warn' | 'error' = 'info'): void {
  try {
    eventBus.emit({ source: 'vfs', level, action, summary, meta });
  } catch {
    // never disrupt VFS flow
  }
}

export type StorageScheme = 'home:/' | 'opfs:/' | 'local:/';

const IDB_NAME = 'nos-local-handles';
const IDB_STORE = 'handles';
let cachedLocalHandle: FileSystemDirectoryHandle | null = null;

export function getScheme(p: string): StorageScheme {
  if (p.startsWith('opfs:/') || p === 'opfs:') return 'opfs:/';
  if (p.startsWith('local:/') || p === 'local:') return 'local:/';
  return 'home:/';
}

export function stripScheme(p: string): string {
  return p.replace(/^(home|opfs|local):\/?/, '').replace(/^\/+/, '');
}

export function joinVfsPath(dir: string, name: string): string {
  const scheme = getScheme(dir);
  const rel = stripScheme(dir).replace(/\/+$/, '');
  const cleanName = name.replace(/^\/+/, '');
  return rel ? `${scheme}${rel}/${cleanName}` : `${scheme}${cleanName}`;
}

export function parentVfsPath(p: string): string {
  const scheme = getScheme(p);
  const rel = stripScheme(p).replace(/\/+$/, '');
  if (!rel) return scheme;
  const idx = rel.lastIndexOf('/');
  return idx === -1 ? scheme : `${scheme}${rel.slice(0, idx)}`;
}

export function validateEntryName(raw: string): string | null {
  const name = raw.trim();
  if (!name) return 'Name cannot be empty.';
  if (name === '.' || name === '..') return 'Reserved dot names are not allowed.';
  if (/[\\/\0]/.test(name)) return 'Name cannot contain slashes or null characters.';
  if (name.length > 120) return 'Name is too long (max 120 characters).';
  return null;
}

function emitVfsChanged(affectedPath: string): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nos:vfs-changed', { detail: { path: affectedPath } }));
  }
}

// ── IndexedDB persistence for File System Access API local folder handle ──
function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveLocalHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  cachedLocalHandle = handle;
  const db = await openHandleDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(handle, 'root');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getSavedLocalHandle(): Promise<FileSystemDirectoryHandle | null> {
  if (cachedLocalHandle) return cachedLocalHandle;
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openHandleDb();
    const handle = await new Promise<FileSystemDirectoryHandle | null>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get('root');
      req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandle) || null);
      req.onerror = () => resolve(null);
    });
    cachedLocalHandle = handle;
    return handle;
  } catch {
    return null;
  }
}

export async function pickLocalFolder(): Promise<FileSystemDirectoryHandle> {
  const picker = (window as any).showDirectoryPicker;
  if (typeof picker !== 'function') {
    throw new Error('File System Access API is not available in this browser.');
  }
  const handle = (await picker({ mode: 'readwrite' })) as FileSystemDirectoryHandle;
  await saveLocalHandle(handle);
  return handle;
}

async function ensureLocalRoot(): Promise<FileSystemDirectoryHandle> {
  const handle = await getSavedLocalHandle();
  if (!handle) {
    throw new Error('No local folder mounted. Click "Mount Folder" first.');
  }
  try {
    const perm = await (handle as any).queryPermission?.({ mode: 'readwrite' });
    if (perm !== 'granted') {
      const req = await (handle as any).requestPermission?.({ mode: 'readwrite' });
      if (req !== 'granted') throw new Error('Permission to access local folder was denied.');
    }
    return handle;
  } catch (err) {
    cachedLocalHandle = null;
    throw err instanceof Error ? err : new Error('Local folder access is no longer available.');
  }
}

async function getOpfsRoot(): Promise<FileSystemDirectoryHandle> {
  if (!navigator.storage?.getDirectory) {
    throw new Error('Origin Private File System (OPFS) is not supported in this browser.');
  }
  return navigator.storage.getDirectory();
}

async function walkDirectoryHandle(
  root: FileSystemDirectoryHandle,
  relPath: string,
  createDirs = false
): Promise<FileSystemDirectoryHandle> {
  const parts = relPath.split('/').filter(Boolean);
  let cur = root;
  for (const part of parts) {
    if (part === '.' || part === '..') throw new Error('Invalid path segment');
    cur = await cur.getDirectoryHandle(part, { create: createDirs });
  }
  return cur;
}

export function guessMimeClient(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.md')) return 'text/markdown';
  if (lower.endsWith('.txt') || lower.endsWith('.wgsl') || lower.endsWith('.log')) return 'text/plain';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html';
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'text/javascript';
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'text/typescript';
  if (lower.endsWith('.css')) return 'text/css';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.ogv')) return 'video/ogg';
  if (lower.endsWith('.srt')) return 'application/x-subrip';
  if (lower.endsWith('.vtt')) return 'text/vtt';
  if (lower.endsWith('.vcf')) return 'text/vcard';
  return 'application/octet-stream';
}

export async function vfsList(dirPath: string): Promise<VfsEntry[]> {
  const scheme = getScheme(dirPath);
  const rel = stripScheme(dirPath);

  if (scheme === 'home:/') {
    if (isStaticMode()) {
      return staticVfsList(dirPath);
    }
    const data = await apiFetch<{ entries: VfsEntry[] }>(
      `/api/vfs/list?path=${encodeURIComponent(dirPath)}`
    );
    emitVfsEvent('vfs.list', `${dirPath} (${data.entries.length} entries)`, { path: dirPath, count: data.entries.length });
    return data.entries;
  }

  const root = scheme === 'opfs:/' ? await getOpfsRoot() : await ensureLocalRoot();
  const dir = await walkDirectoryHandle(root, rel, false);
  const entries: VfsEntry[] = [];
  for await (const [name, handle] of (dir as any).entries() as AsyncIterable<[string, FileSystemHandle]>) {
    const full = rel ? `${scheme}${rel}/${name}` : `${scheme}${name}`;
    if (handle.kind === 'directory') {
      entries.push({
        name,
        path: full,
        isDirectory: true,
        size: 0,
        mtime: Date.now(),
        mime: 'inode/directory',
      });
    } else {
      const file = await (handle as FileSystemFileHandle).getFile();
      entries.push({
        name,
        path: full,
        isDirectory: false,
        size: file.size,
        mtime: file.lastModified,
        mime: file.type || guessMimeClient(name),
      });
    }
  }
  entries.sort((a, b) => (a.isDirectory !== b.isDirectory ? (a.isDirectory ? -1 : 1) : a.name.localeCompare(b.name)));
  return entries;
}

export async function vfsStat(targetPath: string): Promise<VfsEntry> {
  const scheme = getScheme(targetPath);
  if (scheme === 'home:/') {
    if (isStaticMode()) {
      const entry = await staticVfsStat(targetPath);
      if (entry) return entry;
      throw new ApiError('File not found', 404);
    }
    const data = await apiFetch<{ entry: VfsEntry }>(
      `/api/vfs/stat?path=${encodeURIComponent(targetPath)}`
    );
    return data.entry;
  }

  const rel = stripScheme(targetPath).replace(/\/+$/, '');
  const root = scheme === 'opfs:/' ? await getOpfsRoot() : await ensureLocalRoot();
  if (!rel) {
    return {
      name: scheme,
      path: scheme,
      isDirectory: true,
      size: 0,
      mtime: Date.now(),
      mime: 'inode/directory',
    };
  }
  const idx = rel.lastIndexOf('/');
  const parentRel = idx === -1 ? '' : rel.slice(0, idx);
  const name = idx === -1 ? rel : rel.slice(idx + 1);
  const parent = await walkDirectoryHandle(root, parentRel, false);
  try {
    const fileHandle = await parent.getFileHandle(name);
    const file = await fileHandle.getFile();
    return {
      name,
      path: `${scheme}${rel}`,
      isDirectory: false,
      size: file.size,
      mtime: file.lastModified,
      mime: file.type || guessMimeClient(name),
    };
  } catch {
    await parent.getDirectoryHandle(name);
    return {
      name,
      path: `${scheme}${rel}`,
      isDirectory: true,
      size: 0,
      mtime: Date.now(),
      mime: 'inode/directory',
    };
  }
}

export async function vfsReadText(filePath: string): Promise<string> {
  const scheme = getScheme(filePath);
  if (scheme === 'home:/') {
    if (isStaticMode()) {
      const buf = await staticVfsReadBuffer(filePath);
      if (buf === null) throw new ApiError('File not found', 404);
      const text = new TextDecoder().decode(buf);
      emitVfsEvent('vfs.read', `read ${filePath} (${buf.byteLength} B)`, { path: filePath, bytes: buf.byteLength });
      return text;
    }
    const data = await apiFetch<{ content: string }>(
      `/api/vfs/read?path=${encodeURIComponent(filePath)}&format=text`
    );
    emitVfsEvent('vfs.read', `read ${filePath} (${data.content.length} B)`, { path: filePath, bytes: data.content.length });
    return data.content;
  }
  const buf = await vfsReadBuffer(filePath);
  const text = new TextDecoder().decode(buf);
  emitVfsEvent('vfs.read', `read ${filePath} (${buf.byteLength} B)`, { path: filePath, bytes: buf.byteLength });
  return text;
}

export interface VfsJsonReadResult<T> {
  data: T;
  notFound: boolean;
  error?: string;
}

export async function vfsReadJson<T>(
  filePath: string,
  fallback: T,
  validate?: (parsed: unknown) => parsed is T
): Promise<VfsJsonReadResult<T>> {
  try {
    const raw = await vfsReadText(filePath);
    if (!raw.trim()) return { data: fallback, notFound: false };
    const parsed = JSON.parse(raw) as unknown;
    if (validate && !validate(parsed)) {
      return { data: fallback, notFound: false, error: `Unexpected JSON format in ${filePath}` };
    }
    return { data: parsed as T, notFound: false };
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      return { data: fallback, notFound: true };
    }
    const msg = err instanceof Error ? err.message : 'Unable to read JSON file.';
    if (/not found/i.test(msg)) {
      return { data: fallback, notFound: true };
    }
    return { data: fallback, notFound: false, error: msg };
  }
}

export async function vfsReadBuffer(filePath: string): Promise<ArrayBuffer> {
  const scheme = getScheme(filePath);
  if (scheme === 'home:/') {
    if (isStaticMode()) {
      const buf = await staticVfsReadBuffer(filePath);
      if (buf === null) throw new ApiError('File not found', 404);
      return buf;
    }
    return apiFetch<ArrayBuffer>(`/api/vfs/read?path=${encodeURIComponent(filePath)}`);
  }
  const rel = stripScheme(filePath);
  const idx = rel.lastIndexOf('/');
  const parentRel = idx === -1 ? '' : rel.slice(0, idx);
  const name = idx === -1 ? rel : rel.slice(idx + 1);
  const root = scheme === 'opfs:/' ? await getOpfsRoot() : await ensureLocalRoot();
  const dir = await walkDirectoryHandle(root, parentRel, false);
  const handle = await dir.getFileHandle(name);
  const file = await handle.getFile();
  return file.arrayBuffer();
}

export async function vfsWriteText(filePath: string, content: string): Promise<void> {
  const scheme = getScheme(filePath);
  if (scheme === 'home:/') {
    if (isStaticMode()) {
      const bytes = new TextEncoder().encode(content);
      await staticVfsWriteBuffer(filePath, bytes.buffer, guessMimeClient(filePath));
      emitVfsEvent('vfs.write', `write ${filePath} (${bytes.byteLength} B)`, { path: filePath, bytes: bytes.byteLength });
      emitVfsChanged(filePath);
      return;
    }
    await apiFetch('/api/vfs/write', {
      method: 'POST',
      body: JSON.stringify({ path: filePath, content, encoding: 'utf8' }),
    });
    emitVfsEvent('vfs.write', `write ${filePath} (${content.length} B)`, { path: filePath, bytes: content.length });
    emitVfsChanged(filePath);
    return;
  }
  await vfsWriteBuffer(filePath, new TextEncoder().encode(content).buffer);
}

export async function vfsWriteBuffer(filePath: string, buffer: ArrayBuffer): Promise<void> {
  const scheme = getScheme(filePath);
  if (scheme === 'home:/') {
    if (isStaticMode()) {
      await staticVfsWriteBuffer(filePath, buffer, guessMimeClient(filePath));
      emitVfsEvent('vfs.write', `write ${filePath} (${buffer.byteLength} B)`, { path: filePath, bytes: buffer.byteLength });
      emitVfsChanged(filePath);
      return;
    }
    const b64 = await arrayBufferToBase64(buffer);
    await apiFetch('/api/vfs/write', {
      method: 'POST',
      body: JSON.stringify({ path: filePath, content: b64, encoding: 'base64' }),
    });
    emitVfsChanged(filePath);
    return;
  }
  const rel = stripScheme(filePath);
  const idx = rel.lastIndexOf('/');
  const parentRel = idx === -1 ? '' : rel.slice(0, idx);
  const name = idx === -1 ? rel : rel.slice(idx + 1);
  const root = scheme === 'opfs:/' ? await getOpfsRoot() : await ensureLocalRoot();
  const dir = await walkDirectoryHandle(root, parentRel, true);
  const handle = await dir.getFileHandle(name, { create: true });
  const writable = await handle.createWritable();
  await writable.write(buffer);
  await writable.close();
  emitVfsChanged(filePath);
}

export async function vfsMkdir(dirPath: string): Promise<void> {
  const scheme = getScheme(dirPath);
  if (scheme === 'home:/') {
    if (isStaticMode()) {
      await staticVfsMkdir(dirPath);
      emitVfsEvent('vfs.mkdir', `mkdir ${dirPath}`, { path: dirPath });
      emitVfsChanged(dirPath);
      return;
    }
    await apiFetch('/api/vfs/mkdir', {
      method: 'POST',
      body: JSON.stringify({ path: dirPath }),
    });
    emitVfsEvent('vfs.mkdir', `mkdir ${dirPath}`, { path: dirPath });
    emitVfsChanged(dirPath);
    return;
  }
  const root = scheme === 'opfs:/' ? await getOpfsRoot() : await ensureLocalRoot();
  await walkDirectoryHandle(root, stripScheme(dirPath), true);
  emitVfsEvent('vfs.mkdir', `mkdir ${dirPath}`, { path: dirPath });
  emitVfsChanged(dirPath);
}

export async function vfsDelete(targetPath: string): Promise<void> {
  const scheme = getScheme(targetPath);
  if (scheme === 'home:/') {
    if (isStaticMode()) {
      await staticVfsDelete(targetPath);
      emitVfsEvent('vfs.delete', `delete ${targetPath}`, { path: targetPath }, 'warn');
      emitVfsChanged(targetPath);
      return;
    }
    await apiFetch(`/api/vfs/delete?path=${encodeURIComponent(targetPath)}`, {
      method: 'DELETE',
    });
    emitVfsEvent('vfs.delete', `delete ${targetPath}`, { path: targetPath }, 'warn');
    emitVfsChanged(targetPath);
    return;
  }
  const rel = stripScheme(targetPath);
  const idx = rel.lastIndexOf('/');
  const parentRel = idx === -1 ? '' : rel.slice(0, idx);
  const name = idx === -1 ? rel : rel.slice(idx + 1);
  const root = scheme === 'opfs:/' ? await getOpfsRoot() : await ensureLocalRoot();
  const dir = await walkDirectoryHandle(root, parentRel, false);
  await dir.removeEntry(name, { recursive: true });
  emitVfsEvent('vfs.delete', `delete ${targetPath}`, { path: targetPath }, 'warn');
  emitVfsChanged(targetPath);
}

async function copyRecursiveAcrossSchemes(fromPath: string, toPath: string): Promise<void> {
  const cleanFrom = fromPath.replace(/\/+$/, '');
  const cleanTo = toPath.replace(/\/+$/, '');
  if (cleanFrom === cleanTo) {
    throw new Error('Source and destination paths are identical.');
  }
  if (cleanTo.startsWith(`${cleanFrom}/`)) {
    throw new Error('Cannot copy or move a folder into itself.');
  }
  const info = await vfsStat(cleanFrom);
  if (!info.isDirectory) {
    const buf = await vfsReadBuffer(cleanFrom);
    await vfsWriteBuffer(cleanTo, buf);
    return;
  }
  await vfsMkdir(cleanTo);
  const children = await vfsList(cleanFrom);
  for (const child of children) {
    await copyRecursiveAcrossSchemes(child.path, joinVfsPath(cleanTo, child.name));
  }
}

export async function vfsCopy(fromPath: string, toPath: string): Promise<void> {
  if (!isStaticMode() && getScheme(fromPath) === 'home:/' && getScheme(toPath) === 'home:/') {
    await apiFetch('/api/vfs/copy', {
      method: 'POST',
      body: JSON.stringify({ from: fromPath, to: toPath }),
    });
    emitVfsEvent('vfs.copy', `copy ${fromPath} -> ${toPath}`, { from: fromPath, to: toPath });
    emitVfsChanged(toPath);
    return;
  }
  await copyRecursiveAcrossSchemes(fromPath, toPath);
  emitVfsEvent('vfs.copy', `copy ${fromPath} -> ${toPath}`, { from: fromPath, to: toPath });
  emitVfsChanged(toPath);
}

export async function vfsRename(fromPath: string, toPath: string): Promise<void> {
  if (!isStaticMode() && getScheme(fromPath) === 'home:/' && getScheme(toPath) === 'home:/') {
    await apiFetch('/api/vfs/rename', {
      method: 'POST',
      body: JSON.stringify({ from: fromPath, to: toPath }),
    });
    emitVfsEvent('vfs.rename', `rename ${fromPath} -> ${toPath}`, { from: fromPath, to: toPath });
    emitVfsChanged(fromPath);
    emitVfsChanged(toPath);
    return;
  }
  await copyRecursiveAcrossSchemes(fromPath, toPath);
  await vfsDelete(fromPath);
  emitVfsEvent('vfs.rename', `rename ${fromPath} -> ${toPath}`, { from: fromPath, to: toPath });
  emitVfsChanged(fromPath);
  emitVfsChanged(toPath);
}

export async function vfsSearch(baseDir: string, query: string, limit = 60): Promise<VfsEntry[]> {
  if (getScheme(baseDir) === 'home:/') {
    if (isStaticMode()) {
      return staticVfsSearch(baseDir, query, limit);
    }
    const data = await apiFetch<{ entries: VfsEntry[] }>(
      `/api/vfs/search?path=${encodeURIComponent(baseDir)}&q=${encodeURIComponent(query)}&limit=${limit}`
    );
    emitVfsEvent('vfs.search', `search "${query}" in ${baseDir} (${data.entries.length} hits)`, { path: baseDir, query, count: data.entries.length });
    return data.entries;
  }
  const needle = query.trim().toLowerCase();
  const matches: VfsEntry[] = [];
  const walk = async (dir: string) => {
    if (matches.length >= limit) return;
    let items: VfsEntry[];
    try {
      items = await vfsList(dir);
    } catch {
      return;
    }
    for (const item of items) {
      if (matches.length >= limit) break;
      if (!needle || item.name.toLowerCase().includes(needle)) {
        matches.push(item);
      }
      if (item.isDirectory) {
        await walk(item.path);
      }
    }
  };
  await walk(baseDir);
  return matches;
}

export async function vfsGetStorageUsage(): Promise<StorageUsageSummary> {
  if (isStaticMode()) {
    return staticVfsUsage();
  }
  return apiFetch<StorageUsageSummary>('/api/vfs/usage');
}

export async function vfsListTrash(): Promise<TrashEntry[]> {
  if (isStaticMode()) return [];
  const data = await apiFetch<{ items: TrashEntry[] }>('/api/vfs/trash');
  return data.items;
}

export async function vfsMoveToTrash(targetPath: string): Promise<TrashEntry> {
  const data = await apiFetch<{ item: TrashEntry }>('/api/vfs/trash/move', {
    method: 'POST',
    body: JSON.stringify({ path: targetPath }),
  });
  emitVfsEvent('vfs.trash_move', `trashed ${targetPath}`, { path: targetPath }, 'warn');
  emitVfsChanged(targetPath);
  return data.item;
}

export async function vfsRestoreFromTrash(trashId: string): Promise<{ restoredPath: string }> {
  const res = await apiFetch<{ restoredPath: string }>('/api/vfs/trash/restore', {
    method: 'POST',
    body: JSON.stringify({ id: trashId }),
  });
  emitVfsEvent('vfs.trash_restore', `restored ${res.restoredPath}`, { path: res.restoredPath });
  emitVfsChanged(res.restoredPath);
  return res;
}

export async function vfsEmptyTrash(trashId?: string): Promise<void> {
  const url = trashId ? `/api/vfs/trash?id=${encodeURIComponent(trashId)}` : '/api/vfs/trash';
  await apiFetch(url, { method: 'DELETE' });
  emitVfsChanged('home:/.Trash');
}

export async function vfsDownloadToHost(filePath: string): Promise<void> {
  const name = stripScheme(filePath).split('/').pop() || 'download';
  const a = document.createElement('a');
  let revokeUrl: string | null = null;
  if (!isStaticMode() && getScheme(filePath) === 'home:/') {
    a.href = `/api/vfs/read?path=${encodeURIComponent(filePath)}&download=1`;
  } else {
    const buf = await vfsReadBuffer(filePath);
    const url = URL.createObjectURL(new Blob([buf], { type: guessMimeClient(name) }));
    revokeUrl = url;
    a.href = url;
  }
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  if (revokeUrl) {
    window.setTimeout(() => URL.revokeObjectURL(revokeUrl!), 5000);
  }
}

export async function vfsMediaUrl(filePath: string): Promise<{ url: string; revoke: boolean }> {
  if (!isStaticMode() && getScheme(filePath) === 'home:/') {
    return { url: `/api/vfs/read?path=${encodeURIComponent(filePath)}`, revoke: false };
  }
  const buf = await vfsReadBuffer(filePath);
  const mime = guessMimeClient(filePath);
  return { url: URL.createObjectURL(new Blob([buf], { type: mime })), revoke: true };
}

export async function vfsListRecursive(baseDir: string): Promise<Array<{ relPath: string; path: string; size: number; mtime: number }>> {
  const results: Array<{ relPath: string; path: string; size: number; mtime: number }> = [];
  const baseRel = stripScheme(baseDir).replace(/\/+$/, '');
  const walk = async (dir: string) => {
    let entries: VfsEntry[];
    try {
      entries = await vfsList(dir);
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.nos') || entry.name === '.Trash') continue;
      if (entry.isDirectory) {
        await walk(entry.path);
      } else {
        const entryRel = stripScheme(entry.path);
        const relPath = baseRel ? entryRel.slice(baseRel.length + 1) : entryRel;
        results.push({ relPath, path: entry.path, size: entry.size, mtime: entry.mtime });
      }
    }
  };
  await walk(baseDir);
  return results;
}

export async function arrayBufferToBase64(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export async function listServerSnapshots(): Promise<SnapshotManifest[]> {
  if (isStaticMode()) return [];
  const data = await apiFetch<{ snapshots: SnapshotManifest[] }>('/api/vfs/snapshots');
  return data.snapshots;
}

export async function createServerSnapshot(label: string, files: Array<{ path: string; contentBase64: string }>): Promise<SnapshotManifest> {
  const data = await apiFetch<{ snapshot: SnapshotManifest }>('/api/vfs/snapshots', {
    method: 'POST',
    body: JSON.stringify({ label, files }),
  });
  return data.snapshot;
}

export async function restoreServerSnapshot(id: string): Promise<number> {
  const data = await apiFetch<{ files: Array<{ path: string; contentBase64: string }> }>(
    `/api/vfs/snapshots/${encodeURIComponent(id)}`
  );
  for (const f of data.files) {
    await vfsWriteBuffer(`opfs:/${f.path}`, base64ToArrayBuffer(f.contentBase64));
  }
  return data.files.length;
}

export async function deleteServerSnapshot(id: string): Promise<void> {
  await apiFetch(`/api/vfs/snapshots/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
