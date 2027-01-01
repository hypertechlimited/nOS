import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteFile, normalizeVirtualPath, resolveConfinedPath } from './security.ts';

export const VFS_ROOT = path.resolve(process.cwd(), 'vfs');
const PUBLIC_WALLPAPERS_DIR = path.resolve(process.cwd(), 'public', 'wallpapers');

export const MAX_FILE_BYTES = 12 * 1024 * 1024; // 12 MB
export const MAX_SNAPSHOT_TOTAL_BYTES = 50 * 1024 * 1024; // 50 MB

export interface VfsStatEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  mtime: number;
  mime: string;
}

export interface TrashEntry {
  id: string;
  name: string;
  originalPath: string;
  trashName: string;
  isDirectory: boolean;
  size: number;
  deletedAt: number;
}

export interface StorageUsageSummary {
  totalBytes: number;
  fileCount: number;
  dirCount: number;
  breakdown: Array<{ folder: string; bytes: number; files: number }>;
}

export interface SnapshotManifest {
  id: string;
  label: string;
  createdAt: string;
  fileCount: number;
  totalBytes: number;
}

const MIME_MAP: Record<string, string> = {
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.ts': 'text/typescript; charset=utf-8',
  '.tsx': 'text/typescript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4',
  '.ogv': 'video/ogg',
  '.pdf': 'application/pdf',
  '.wgsl': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.srt': 'application/x-subrip; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8',
  '.vcf': 'text/vcard; charset=utf-8',
};

export function guessMime(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  return MIME_MAP[ext] || 'application/octet-stream';
}

export function getUserRoot(username: string): string {
  const safeName = username.toLowerCase().replace(/[^a-z0-9_-]/g, '');
  if (!safeName) throw new Error('Invalid username for workspace root');
  const root = path.resolve(VFS_ROOT, safeName);
  if (!root.startsWith(VFS_ROOT + path.sep)) {
    throw new Error('Workspace root escapes VFS directory');
  }
  return root;
}

/**
 * Provisions default workspace directories, starter documents, and wallpapers
 * for a user without overwriting existing files.
 */
export function ensureUserWorkspace(username: string): void {
  const root = getUserRoot(username);
  const dirs = [
    'Desktop',
    'Documents',
    'Pictures',
    'Music',
    'Videos',
    'Projects',
    'OPFS_Sync',
    '.Trash',
    '.nos',
    '.nos-sync/snapshots',
  ];
  for (const d of dirs) {
    fs.mkdirSync(path.join(root, d), { recursive: true });
  }

  // Seed bundled wallpapers into Pictures/ if missing
  if (fs.existsSync(PUBLIC_WALLPAPERS_DIR)) {
    for (const file of fs.readdirSync(PUBLIC_WALLPAPERS_DIR)) {
      if (!/\.(jpg|jpeg|png|webp)$/i.test(file)) continue;
      const dst = path.join(root, 'Pictures', file);
      if (!fs.existsSync(dst)) {
        fs.copyFileSync(path.join(PUBLIC_WALLPAPERS_DIR, file), dst);
      }
    }
  }

  const welcomePath = path.join(root, 'Documents', 'Welcome.md');
  if (!fs.existsSync(welcomePath)) {
    atomicWriteFile(
      welcomePath,
      [
        '# Welcome to nOS',
        '',
        'Your workspace runs on a clean Native Services + HAL architecture designed for',
        'smooth daily workflows and future bare-metal / BIOS OS portability.',
        '',
        '## Daily Highlights',
        '- **Spotlight (`Ctrl+K` / `Cmd+K`)**: Search apps, live files, clipboard history, and quick math (`= 24 * 60`).',
        '- **Files**: Copy, cut, paste, upload/download, recursive search, and safe Trash recovery across `home:/`, `opfs:/`, and `local:/`.',
        '- **Focus & Clock**: Click the top-bar clock for Countdown / Pomodoro timers, Stopwatch, and Alarms.',
        '- **Terminal**: Built-in POSIX-style helpers (`find`, `grep`, `head`, `tail`, `wc`, `df`, `service`, `hal`, `open`).',
        '',
      ].join('\n')
    );
  }

  const demoHtmlPath = path.join(root, 'Projects', 'LiquidCard.html');
  if (!fs.existsSync(demoHtmlPath)) {
    atomicWriteFile(
      demoHtmlPath,
      `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Liquid Card Demo</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; font-family: system-ui, sans-serif; background: radial-gradient(circle at 20% 20%, #1e3a8a, #090d16 65%); color: #f8fafc; }
  .card { max-width: 380px; padding: 28px; border-radius: 22px; background: rgba(255,255,255,.08); backdrop-filter: blur(22px); border: 1px solid rgba(255,255,255,.16); }
  h1 { margin: 0 0 10px; font-size: 20px; }
  p { margin: 0; line-height: 1.55; color: #cbd5e1; font-size: 14px; }
</style>
</head>
<body>
  <div class="card">
    <h1>Sandboxed HTML Preview</h1>
    <p>This document runs safely inside an isolated iframe with no access to your session or parent OS window.</p>
  </div>
</body>
</html>
`
    );
  }
}

export function listDirectory(username: string, virtualPath: string): VfsStatEntry[] {
  const root = getUserRoot(username);
  ensureUserWorkspace(username);
  const rel = normalizeVirtualPath(virtualPath);
  const target = resolveConfinedPath(root, rel);
  if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
    throw new Error('Directory not found');
  }

  const entries: VfsStatEntry[] = [];
  for (const dirent of fs.readdirSync(target, { withFileTypes: true })) {
    const full = path.join(target, dirent.name);
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(full);
    } catch {
      continue;
    }
    if (stat.isSymbolicLink()) continue; // hide symlinks to maintain isolation
    const entryRel = rel ? `${rel}/${dirent.name}` : dirent.name;
    entries.push({
      name: dirent.name,
      path: `home:/${entryRel}`,
      isDirectory: stat.isDirectory(),
      size: stat.isDirectory() ? 0 : stat.size,
      mtime: Math.floor(stat.mtimeMs),
      mime: stat.isDirectory() ? 'inode/directory' : guessMime(dirent.name),
    });
  }

  entries.sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  return entries;
}

export function statUserEntry(username: string, virtualPath: string): VfsStatEntry {
  const root = getUserRoot(username);
  const rel = normalizeVirtualPath(virtualPath);
  const target = resolveConfinedPath(root, rel);
  if (!fs.existsSync(target)) throw new Error('Entry not found');
  const stat = fs.lstatSync(target);
  if (stat.isSymbolicLink()) throw new Error('Entry not found');
  return {
    name: rel ? path.basename(target) : 'home:/',
    path: `home:/${rel}`,
    isDirectory: stat.isDirectory(),
    size: stat.isDirectory() ? 0 : stat.size,
    mtime: Math.floor(stat.mtimeMs),
    mime: stat.isDirectory() ? 'inode/directory' : guessMime(target),
  };
}

export function readUserFile(username: string, virtualPath: string): { buffer: Buffer; mime: string; name: string; stat: fs.Stats } {
  const root = getUserRoot(username);
  const target = resolveConfinedPath(root, virtualPath);
  if (!fs.existsSync(target)) {
    throw new Error('File not found');
  }
  const stat = fs.statSync(target);
  if (stat.isDirectory()) {
    throw new Error('Cannot read a directory');
  }
  if (stat.size > MAX_FILE_BYTES) {
    throw new Error('File exceeds maximum readable size (12 MB)');
  }
  return {
    buffer: fs.readFileSync(target),
    mime: guessMime(target),
    name: path.basename(target),
    stat,
  };
}

function assertNotProtectedSystemPath(rel: string): void {
  const lower = rel.toLowerCase();
  if (
    lower === '.trash' ||
    lower.startsWith('.trash/') ||
    lower === '.nos/settings.json' ||
    lower === '.nos/trash.json' ||
    lower === '.nos/apps' ||
    lower.startsWith('.nos/apps/') ||
    lower === '.nos-sync' ||
    lower.startsWith('.nos-sync/')
  ) {
    throw new Error('Cannot modify protected system metadata directly.');
  }
}

export function writeUserFile(username: string, virtualPath: string, data: Buffer | string): VfsStatEntry {
  const root = getUserRoot(username);
  const rel = normalizeVirtualPath(virtualPath);
  if (!rel) throw new Error('File path cannot be empty');
  assertNotProtectedSystemPath(rel);
  const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
  if (buf.length > MAX_FILE_BYTES) {
    throw new Error('File exceeds 12 MB upload limit');
  }
  const target = resolveConfinedPath(root, rel);
  atomicWriteFile(target, buf);
  const stat = fs.statSync(target);
  return {
    name: path.basename(target),
    path: `home:/${rel}`,
    isDirectory: false,
    size: stat.size,
    mtime: Math.floor(stat.mtimeMs),
    mime: guessMime(target),
  };
}

export function makeUserDirectory(username: string, virtualPath: string): void {
  const root = getUserRoot(username);
  const rel = normalizeVirtualPath(virtualPath);
  if (!rel) throw new Error('Directory path cannot be empty');
  assertNotProtectedSystemPath(rel);
  const target = resolveConfinedPath(root, rel);
  fs.mkdirSync(target, { recursive: true });
}

export function renameUserEntry(username: string, fromPath: string, toPath: string): void {
  const root = getUserRoot(username);
  const fromRel = normalizeVirtualPath(fromPath);
  const toRel = normalizeVirtualPath(toPath);
  if (!fromRel || !toRel) throw new Error('Source and destination paths are required');
  assertNotProtectedSystemPath(fromRel);
  assertNotProtectedSystemPath(toRel);
  const src = resolveConfinedPath(root, fromRel);
  const dst = resolveConfinedPath(root, toRel);
  if (!fs.existsSync(src)) throw new Error('Source entry not found');
  if (dst.startsWith(src + path.sep)) {
    throw new Error('Cannot move a folder inside itself');
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.renameSync(src, dst);
}

function copyTreeConfined(src: string, dst: string): void {
  const stat = fs.lstatSync(src);
  if (stat.isSymbolicLink()) return;
  if (stat.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const child of fs.readdirSync(src)) {
      copyTreeConfined(path.join(src, child), path.join(dst, child));
    }
    return;
  }
  if (stat.size > MAX_FILE_BYTES) {
    throw new Error(`File "${path.basename(src)}" exceeds 12 MB limit`);
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

export function copyUserEntry(username: string, fromPath: string, toPath: string): VfsStatEntry {
  const root = getUserRoot(username);
  const fromRel = normalizeVirtualPath(fromPath);
  const toRel = normalizeVirtualPath(toPath);
  if (!fromRel || !toRel) throw new Error('Source and destination paths are required');
  if (fromRel === toRel) throw new Error('Source and destination paths are identical');
  const src = resolveConfinedPath(root, fromRel);
  const dst = resolveConfinedPath(root, toRel);
  if (!fs.existsSync(src)) throw new Error('Source entry not found');
  if (dst.startsWith(src + path.sep)) {
    throw new Error('Cannot copy a folder into itself');
  }
  copyTreeConfined(src, dst);
  return statUserEntry(username, `home:/${toRel}`);
}

export function deleteUserEntry(username: string, virtualPath: string): void {
  const root = getUserRoot(username);
  const rel = normalizeVirtualPath(virtualPath);
  if (!rel) throw new Error('Cannot delete workspace root');
  assertNotProtectedSystemPath(rel);
  const target = resolveConfinedPath(root, rel);
  if (!fs.existsSync(target)) throw new Error('Entry not found');
  fs.rmSync(target, { recursive: true, force: true });
}

export function searchUserFiles(
  username: string,
  baseVirtualPath: string,
  query: string,
  limit = 60
): VfsStatEntry[] {
  const root = getUserRoot(username);
  ensureUserWorkspace(username);
  const baseRel = normalizeVirtualPath(baseVirtualPath || 'home:/');
  const startDir = resolveConfinedPath(root, baseRel);
  if (!fs.existsSync(startDir) || !fs.statSync(startDir).isDirectory()) {
    return [];
  }
  const needle = query.trim().toLowerCase();
  const results: VfsStatEntry[] = [];
  const cap = Math.max(1, Math.min(200, limit));

  const walk = (dir: string, relPrefix: string) => {
    if (results.length >= cap) return;
    let items: fs.Dirent[];
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const dirent of items) {
      if (results.length >= cap) break;
      if (dirent.name === '.nos' || dirent.name === '.nos-sync' || dirent.name === '.Trash') continue;
      const full = path.join(dir, dirent.name);
      let stat: fs.Stats;
      try {
        stat = fs.lstatSync(full);
      } catch {
        continue;
      }
      if (stat.isSymbolicLink()) continue;
      const entryRel = relPrefix ? `${relPrefix}/${dirent.name}` : dirent.name;
      if (!needle || dirent.name.toLowerCase().includes(needle) || entryRel.toLowerCase().includes(needle)) {
        results.push({
          name: dirent.name,
          path: `home:/${entryRel}`,
          isDirectory: stat.isDirectory(),
          size: stat.isDirectory() ? 0 : stat.size,
          mtime: Math.floor(stat.mtimeMs),
          mime: stat.isDirectory() ? 'inode/directory' : guessMime(dirent.name),
        });
      }
      if (stat.isDirectory()) {
        walk(full, entryRel);
      }
    }
  };

  walk(startDir, baseRel);
  return results;
}

function measureTree(dir: string): { bytes: number; files: number; dirs: number } {
  let bytes = 0;
  let files = 0;
  let dirs = 0;
  let items: fs.Dirent[];
  try {
    items = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return { bytes, files, dirs };
  }
  for (const dirent of items) {
    const full = path.join(dir, dirent.name);
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(full);
    } catch {
      continue;
    }
    if (stat.isSymbolicLink()) continue;
    if (stat.isDirectory()) {
      dirs += 1;
      const sub = measureTree(full);
      bytes += sub.bytes;
      files += sub.files;
      dirs += sub.dirs;
    } else {
      files += 1;
      bytes += stat.size;
    }
  }
  return { bytes, files, dirs };
}

export function getStorageUsage(username: string): StorageUsageSummary {
  const root = getUserRoot(username);
  ensureUserWorkspace(username);
  const breakdown: Array<{ folder: string; bytes: number; files: number }> = [];
  let totalBytes = 0;
  let fileCount = 0;
  let dirCount = 0;

  for (const dirent of fs.readdirSync(root, { withFileTypes: true })) {
    const full = path.join(root, dirent.name);
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(full);
    } catch {
      continue;
    }
    if (stat.isSymbolicLink()) continue;
    if (stat.isDirectory()) {
      dirCount += 1;
      const sub = measureTree(full);
      totalBytes += sub.bytes;
      fileCount += sub.files;
      dirCount += sub.dirs;
      breakdown.push({ folder: dirent.name, bytes: sub.bytes, files: sub.files });
    } else {
      fileCount += 1;
      totalBytes += stat.size;
    }
  }

  breakdown.sort((a, b) => b.bytes - a.bytes);
  return { totalBytes, fileCount, dirCount, breakdown };
}

function getTrashIndexPath(username: string): string {
  return path.join(getUserRoot(username), '.nos', 'trash.json');
}

function safeReadJsonWithBackup<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    try {
      const corruptPath = `${filePath}.corrupt-${Date.now()}.bak`;
      if (fs.existsSync(filePath)) {
        fs.copyFileSync(filePath, corruptPath);
      }
    } catch {
      // ignore backup failure
    }
    return fallback;
  }
}

function readTrashIndex(username: string): TrashEntry[] {
  const indexPath = getTrashIndexPath(username);
  const parsed = safeReadJsonWithBackup<unknown>(indexPath, []);
  return Array.isArray(parsed) ? (parsed as TrashEntry[]) : [];
}

function saveTrashIndex(username: string, items: TrashEntry[]): void {
  atomicWriteFile(getTrashIndexPath(username), JSON.stringify(items, null, 2));
}

export function listTrash(username: string): TrashEntry[] {
  ensureUserWorkspace(username);
  const trashDir = resolveConfinedPath(getUserRoot(username), '.Trash');
  const existing = new Set(fs.existsSync(trashDir) ? fs.readdirSync(trashDir) : []);
  const items = readTrashIndex(username).filter((i) => existing.has(i.trashName));
  return items.sort((a, b) => b.deletedAt - a.deletedAt);
}

export function moveToTrash(username: string, virtualPath: string): TrashEntry {
  const root = getUserRoot(username);
  ensureUserWorkspace(username);
  const rel = normalizeVirtualPath(virtualPath);
  if (!rel) throw new Error('Cannot trash workspace root');
  if (rel === '.Trash' || rel.startsWith('.Trash/') || rel === '.nos' || rel.startsWith('.nos/')) {
    throw new Error('Cannot move protected system folders to Trash');
  }
  const src = resolveConfinedPath(root, rel);
  if (!fs.existsSync(src)) throw new Error('Entry not found');
  const stat = fs.lstatSync(src);
  if (stat.isSymbolicLink()) throw new Error('Unsupported entry');

  const size = stat.isDirectory() ? measureTree(src).bytes : stat.size;
  const id = `trash-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const baseName = path.basename(src);
  const trashName = `${id}-${baseName}`;
  const dst = resolveConfinedPath(root, `.Trash/${trashName}`);
  fs.renameSync(src, dst);

  const entry: TrashEntry = {
    id,
    name: baseName,
    originalPath: `home:/${rel}`,
    trashName,
    isDirectory: stat.isDirectory(),
    size,
    deletedAt: Date.now(),
  };
  const next = [entry, ...listTrash(username)];
  saveTrashIndex(username, next);
  return entry;
}

export function restoreFromTrash(username: string, trashId: string): { restoredPath: string } {
  const root = getUserRoot(username);
  ensureUserWorkspace(username);
  const items = listTrash(username);
  const match = items.find((i) => i.id === trashId);
  if (!match) throw new Error('Trash item not found');

  const src = resolveConfinedPath(root, `.Trash/${match.trashName}`);
  if (!fs.existsSync(src)) throw new Error('Trash payload missing');

  const origRel = normalizeVirtualPath(match.originalPath);
  let targetRel = origRel || `Documents/${match.name}`;
  let dst = resolveConfinedPath(root, targetRel);
  if (fs.existsSync(dst)) {
    const ext = match.isDirectory ? '' : path.extname(match.name);
    const stem = ext ? match.name.slice(0, -ext.length) : match.name;
    const parent = path.posix.dirname(targetRel);
    const altName = `${stem}-restored-${Date.now().toString().slice(-4)}${ext}`;
    targetRel = parent === '.' ? altName : `${parent}/${altName}`;
    dst = resolveConfinedPath(root, targetRel);
  }

  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.renameSync(src, dst);
  saveTrashIndex(
    username,
    items.filter((i) => i.id !== trashId)
  );
  return { restoredPath: `home:/${targetRel}` };
}

export function emptyTrash(username: string, trashId?: string): void {
  const root = getUserRoot(username);
  ensureUserWorkspace(username);
  const items = listTrash(username);
  if (trashId) {
    const match = items.find((i) => i.id === trashId);
    if (!match) throw new Error('Trash item not found');
    const target = resolveConfinedPath(root, `.Trash/${match.trashName}`);
    if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
    saveTrashIndex(
      username,
      items.filter((i) => i.id !== trashId)
    );
    return;
  }

  const trashDir = resolveConfinedPath(root, '.Trash');
  if (fs.existsSync(trashDir)) {
    for (const child of fs.readdirSync(trashDir)) {
      fs.rmSync(path.join(trashDir, child), { recursive: true, force: true });
    }
  }
  saveTrashIndex(username, []);
}

export function getUserSettings(username: string): Record<string, unknown> {
  const root = getUserRoot(username);
  ensureUserWorkspace(username);
  const settingsPath = path.join(root, '.nos', 'settings.json');
  const parsed = safeReadJsonWithBackup<unknown>(settingsPath, {});
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

function stripDangerousKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripDangerousKeys);
  if (value && typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      clean[k] = stripDangerousKeys(v);
    }
    return clean;
  }
  return value;
}

export function saveUserSettings(username: string, settings: Record<string, unknown>): Record<string, unknown> {
  const root = getUserRoot(username);
  ensureUserWorkspace(username);
  const settingsPath = path.join(root, '.nos', 'settings.json');
  const cleanSettings = stripDangerousKeys(settings) as Record<string, unknown>;
  const serialized = JSON.stringify(cleanSettings, null, 2);
  if (serialized.length > 64 * 1024) {
    throw new Error('Settings payload too large');
  }
  atomicWriteFile(settingsPath, serialized);
  return cleanSettings;
}

function getSnapshotsDir(username: string): string {
  const root = getUserRoot(username);
  const dir = path.join(root, '.nos-sync', 'snapshots');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function listSnapshots(username: string): SnapshotManifest[] {
  const dir = getSnapshotsDir(username);
  const list: SnapshotManifest[] = [];
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.json')) continue;
    try {
      const data = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      list.push({
        id: data.id,
        label: data.label,
        createdAt: data.createdAt,
        fileCount: data.fileCount,
        totalBytes: data.totalBytes,
      });
    } catch {
      // skip corrupt manifest
    }
  }
  return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function createSnapshot(
  username: string,
  label: string,
  files: Array<{ path: string; contentBase64: string }>
): SnapshotManifest {
  const dir = getSnapshotsDir(username);
  if (!Array.isArray(files) || files.length > 500) {
    throw new Error('Snapshot must contain at most 500 files');
  }
  let totalBytes = 0;
  for (const f of files) {
    if (!f || typeof f.path !== 'string' || typeof f.contentBase64 !== 'string') {
      throw new Error('Invalid snapshot file entry');
    }
    normalizeVirtualPath(f.path);
    totalBytes += Math.floor((f.contentBase64.length * 3) / 4);
  }
  if (totalBytes > MAX_SNAPSHOT_TOTAL_BYTES) {
    throw new Error('Snapshot exceeds 50 MB limit');
  }

  let existingSize = 0;
  for (const name of fs.readdirSync(dir)) {
    try {
      existingSize += fs.statSync(path.join(dir, name)).size;
    } catch {
      // ignore
    }
  }
  if (existingSize + totalBytes > MAX_SNAPSHOT_TOTAL_BYTES * 2) {
    throw new Error('Snapshot quota reached — delete older snapshots first');
  }

  const id = `snap-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const manifest = {
    id,
    label: (label || 'Manual Snapshot').slice(0, 64),
    createdAt: new Date().toISOString(),
    fileCount: files.length,
    totalBytes,
    files,
  };
  atomicWriteFile(path.join(dir, `${id}.json`), JSON.stringify(manifest));
  return {
    id: manifest.id,
    label: manifest.label,
    createdAt: manifest.createdAt,
    fileCount: manifest.fileCount,
    totalBytes: manifest.totalBytes,
  };
}

export function getSnapshot(username: string, id: string): { id: string; label: string; createdAt: string; files: Array<{ path: string; contentBase64: string }> } {
  if (!/^snap-[0-9]+-[a-f0-9]{6}$/.test(id)) {
    throw new Error('Invalid snapshot ID');
  }
  const filePath = path.join(getSnapshotsDir(username), `${id}.json`);
  if (!fs.existsSync(filePath)) throw new Error('Snapshot not found');
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

export function deleteSnapshot(username: string, id: string): void {
  if (!/^snap-[0-9]+-[a-f0-9]{6}$/.test(id)) {
    throw new Error('Invalid snapshot ID');
  }
  const filePath = path.join(getSnapshotsDir(username), `${id}.json`);
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
}
