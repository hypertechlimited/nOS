import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRightLeft,
  ArrowUp,
  Archive,
  ChevronRight,
  ClipboardPaste,
  Copy,
  Download,
  Edit3,
  Eye,
  File as FileIcon,
  FilePlus2,
  Folder,
  FolderPlus,
  Grid,
  HardDrive,
  History,
  List,
  Menu,
  RefreshCw,
  RotateCcw,
  Save,
  Scissors,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { OsConfirmDialog, OsPromptDialog, type OsConfirmConfig, type OsPromptConfig } from '../components/OsDialog';
import { QuickLookModal } from '../components/QuickLookModal';
import { OsCheckbox } from '../components/ui/ExpressiveControls';
import { formatBytes } from '../lib/api';
import { findAppForFile } from '../lib/apps';
import type { ContentScanResult } from '../lib/securityScanner';
import { antivirusService } from '../services/antivirusService';
import { clipboardService } from '../services/clipboardService';
import type { ConflictPolicy } from '../lib/syncLogic';
import {
  arrayBufferToBase64,
  createServerSnapshot,
  deleteServerSnapshot,
  getSavedLocalHandle,
  getScheme,
  joinVfsPath,
  listServerSnapshots,
  parentVfsPath,
  pickLocalFolder,
  restoreServerSnapshot,
  stripScheme,
  validateEntryName,
  vfsCopy,
  vfsDelete,
  vfsDownloadToHost,
  vfsEmptyTrash,
  vfsList,
  vfsListRecursive,
  vfsListTrash,
  vfsMkdir,
  vfsMoveToTrash,
  vfsReadBuffer,
  vfsReadText,
  vfsRename,
  vfsRestoreFromTrash,
  vfsSearch,
  vfsWriteBuffer,
  vfsWriteText,
  type StorageScheme,
} from '../lib/vfs';
import type {
  AppRuntimeProps,
  SnapshotManifest,
  SyncDiffItem,
  SyncFileMeta,
  TrashEntry,
  VfsEntry,
} from '../types/os';

const BASELINE_STORAGE_KEY = 'nos-opfs-sync-baseline-v2';

function makeDuplicateName(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return `${name} (copy)`;
  return `${name.slice(0, dot)} (copy)${name.slice(dot)}`;
}

export const FilesApp: React.FC<AppRuntimeProps> = ({
  args,
  isFocused,
  layoutMode,
  openApp,
  recordRecent,
  notify,
  playSound,
  onTitleChange,
}) => {
  const [cwd, setCwd] = useState<string>(args?.path || 'home:/');
  const [trashView, setTrashView] = useState(args?.path === 'home:/.Trash');
  const [trashItems, setTrashItems] = useState<TrashEntry[]>([]);
  const [dropActive, setDropActive] = useState(false);
  const [entries, setEntries] = useState<VfsEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [deepSearch, setDeepSearch] = useState(false);
  const [sortBy, setSortBy] = useState<'name' | 'size' | 'mtime'>('name');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [selected, setSelected] = useState<string | null>(null);
  const [localMountName, setLocalMountName] = useState<string | null>(null);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [syncPanelOpen, setSyncPanelOpen] = useState(false);
  const [clipboardOp, setClipboardOp] = useState<{ mode: 'copy' | 'cut'; entry: VfsEntry } | null>(null);

  const [editing, setEditing] = useState<{ path: string; content: string; saving: boolean } | null>(null);
  const [quickLookPath, setQuickLookPath] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<{
    path: string;
    name: string;
    sha256: string;
    size: number;
    scan: ContentScanResult;
  } | null>(null);
  const [promptConfig, setPromptConfig] = useState<OsPromptConfig | null>(null);
  const [confirmConfig, setConfirmConfig] = useState<OsConfirmConfig | null>(null);

  // Sync & Snapshot state
  const [policy, setPolicy] = useState<ConflictPolicy>('newer');
  const [propagateDeletes, setPropagateDeletes] = useState(false);
  const [autoBackup, setAutoBackup] = useState(true);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncPlan, setSyncPlan] = useState<SyncDiffItem[]>([]);
  const [snapshots, setSnapshots] = useState<SnapshotManifest[]>([]);
  const [snapLabel, setSnapLabel] = useState('');
  const workerRef = useRef<Worker | null>(null);
  const workerSeq = useRef(0);
  const pendingWorker = useRef(new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>());
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const isMobile = layoutMode === 'mobile';

  useEffect(() => {
    if (args?.path) {
      if (args.path === 'home:/.Trash') {
        setTrashView(true);
      } else {
        setTrashView(false);
        setCwd(args.path);
      }
    }
  }, [args?.path]);

  // Lazily initialize dedicated Sync Web Worker
  const callWorker = useCallback((payload: Record<string, unknown>, transfer: Transferable[] = []) => {
    if (!workerRef.current) {
      const w = new Worker(new URL('../workers/syncWorker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent) => {
        const { id, ok, error: errMsg, ...rest } = e.data || {};
        const waiter = pendingWorker.current.get(id);
        if (!waiter) return;
        pendingWorker.current.delete(id);
        if (ok) waiter.resolve(rest);
        else waiter.reject(new Error(errMsg || 'Sync worker error'));
      };
      workerRef.current = w;
    }
    const id = ++workerSeq.current;
    return new Promise<any>((resolve, reject) => {
      pendingWorker.current.set(id, { resolve, reject });
      workerRef.current!.postMessage({ ...payload, id }, transfer);
    });
  }, []);

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    getSavedLocalHandle().then((h) => {
      if (h) setLocalMountName(h.name);
    });
  }, []);

  const refresh = useCallback(
    async (target = cwd, isTrash = trashView, searchStr = query, useDeep = deepSearch) => {
      setLoading(true);
      setError(null);
      try {
        if (isTrash) {
          const items = await vfsListTrash();
          setTrashItems(items);
          setSelected(null);
          onTitleChange?.('Files — Trash');
        } else if (useDeep && searchStr.trim().length > 0) {
          const base = getScheme(target) === 'home:/' ? 'home:/' : getScheme(target);
          const found = await vfsSearch(base, searchStr.trim(), 80);
          setEntries(found);
          setSelected(null);
          onTitleChange?.(`Files — Search "${searchStr.trim()}"`);
        } else {
          const list = await vfsList(target);
          setEntries(list);
          setSelected(null);
          onTitleChange?.(`Files — ${target}`);
        }
      } catch (err) {
        setEntries([]);
        setError(err instanceof Error ? err.message : 'Unable to read directory.');
      } finally {
        setLoading(false);
      }
    },
    [cwd, trashView, query, deepSearch, onTitleChange]
  );

  useEffect(() => {
    if (deepSearch && query.trim()) {
      const t = window.setTimeout(() => refresh(cwd, trashView, query, deepSearch), 220);
      return () => window.clearTimeout(t);
    }
    refresh(cwd, trashView, query, deepSearch);
  }, [cwd, trashView, deepSearch, query, refresh]);

  useEffect(() => {
    const onChanged = () => {
      refresh(cwd, trashView, query, deepSearch);
    };
    window.addEventListener('nos:vfs-changed', onChanged);
    return () => window.removeEventListener('nos:vfs-changed', onChanged);
  }, [cwd, trashView, query, deepSearch, refresh]);

  const loadSnapshots = useCallback(async () => {
    try {
      setSnapshots(await listServerSnapshots());
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (syncPanelOpen) loadSnapshots();
  }, [syncPanelOpen, loadSnapshots]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = entries.filter((e) => deepSearch || !q || e.name.toLowerCase().includes(q));
    list.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      if (sortBy === 'size') return b.size - a.size;
      if (sortBy === 'mtime') return b.mtime - a.mtime;
      return a.name.localeCompare(b.name);
    });
    return list;
  }, [entries, query, sortBy, deepSearch]);

  const breadcrumbs = useMemo(() => {
    const scheme = getScheme(cwd);
    const rel = stripScheme(cwd).replace(/\/+$/, '');
    const parts = rel ? rel.split('/') : [];
    const crumbs: Array<{ label: string; path: string }> = [{ label: scheme.slice(0, -1), path: scheme }];
    let acc = '';
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      crumbs.push({ label: part, path: `${scheme}${acc}` });
    }
    return crumbs;
  }, [cwd]);

  const navigate = (next: string) => {
    setTrashView(false);
    setDeepSearch(false);
    setCwd(next);
    setMobileSheetOpen(false);
  };

  const handleOpenEntry = async (entry: VfsEntry) => {
    if (entry.isDirectory) {
      navigate(entry.path);
      return;
    }
    playSound('open');
    const appId = findAppForFile(entry.name);
    recordRecent(entry.path, appId);
    openApp(appId, { path: entry.path });
  };

  const handleUploadFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    let okCount = 0;
    let blockedCount = 0;
    for (const file of arr) {
      if (file.size > 12 * 1024 * 1024) {
        notify(`Skipped "${file.name}" (exceeds 12 MB limit).`, 'warning');
        continue;
      }
      try {
        const buf = await file.arrayBuffer();
        const decision = await antivirusService.scanIncomingPayload(file.name, buf, 'upload', cwd);
        if (!decision.allowed) {
          blockedCount += 1;
          setScanResult({
            path: decision.quarantined?.vaultPath || joinVfsPath(cwd, file.name),
            name: file.name,
            sha256: decision.sha256,
            size: decision.size,
            scan: decision.scan,
          });
          notify(
            `File Shield quarantined "${file.name}" (${decision.scan.riskLevel.toUpperCase()}).`,
            'error',
            'security'
          );
          continue;
        }
        await vfsWriteBuffer(joinVfsPath(cwd, file.name), buf);
        okCount += 1;
        if (decision.warned) {
          setScanResult({
            path: joinVfsPath(cwd, file.name),
            name: file.name,
            sha256: decision.sha256,
            size: decision.size,
            scan: decision.scan,
          });
          notify(`"${file.name}" uploaded with low/medium heuristic warning.`, 'warning', 'security');
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : `Upload failed for ${file.name}.`, 'error');
      }
    }
    if (blockedCount > 0 && okCount === 0) {
      playSound('error');
    } else if (okCount > 0) {
      playSound('sync');
      notify(`Uploaded ${okCount} verified file(s) to ${cwd}`, 'success');
      refresh(cwd, false, query, deepSearch);
    }
  };

  const handleNewFolder = () => {
    setPromptConfig({
      title: 'Create New Folder',
      description: `Destination: ${cwd}`,
      label: 'Folder Name',
      placeholder: 'Project Notes',
      confirmLabel: 'Create Folder',
      validate: validateEntryName,
      onConfirm: async (name) => {
        await vfsMkdir(joinVfsPath(cwd, name));
        notify(`Created folder "${name}".`, 'success', 'files');
        refresh(cwd, false, query, deepSearch);
      },
    });
  };

  const handleNewFile = () => {
    setPromptConfig({
      title: 'Create New File',
      description: `Destination: ${cwd}`,
      label: 'File Name',
      placeholder: 'note.md',
      confirmLabel: 'Create File',
      validate: validateEntryName,
      onConfirm: async (name) => {
        const full = joinVfsPath(cwd, name);
        await vfsWriteText(full, '');
        notify(`Created "${name}".`, 'success', 'files');
        refresh(cwd, false, query, deepSearch);
        setEditing({ path: full, content: '', saving: false });
      },
    });
  };

  const handleQuickEdit = async (entry: VfsEntry) => {
    if (entry.isDirectory) return;
    try {
      const content = await vfsReadText(entry.path);
      setEditing({ path: entry.path, content, saving: false });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Cannot open file as text.', 'error', 'files');
    }
  };

  const handleScanEntry = async (entry: VfsEntry) => {
    if (entry.isDirectory) return;
    try {
      const res = await antivirusService.scanVfsFile(entry.path);
      setScanResult({
        path: entry.path,
        name: entry.name,
        sha256: res.sha256,
        size: res.size,
        scan: res.scan,
      });
      if (res.scan.clean) {
        playSound('sync');
        notify(`"${entry.name}" verified clean (SHA-256 ${res.sha256.slice(0, 10)}…).`, 'success', 'files');
      } else {
        playSound('error');
        notify(`"${entry.name}" flagged (${res.scan.findings.length} finding(s)).`, 'warning', 'files');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to scan file.', 'error', 'files');
    }
  };

  const handleSaveEdit = async () => {
    if (!editing) return;
    setEditing((prev) => (prev ? { ...prev, saving: true } : null));
    try {
      await vfsWriteText(editing.path, editing.content);
      playSound('sync');
      notify('File saved.', 'success', 'files');
      setEditing(null);
      refresh(cwd, trashView, query, deepSearch);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Save failed.', 'error', 'files');
      setEditing((prev) => (prev ? { ...prev, saving: false } : null));
    }
  };

  const handleRename = (entry: VfsEntry) => {
    setPromptConfig({
      title: `Rename ${entry.isDirectory ? 'Folder' : 'File'}`,
      description: `Current path: ${entry.path}`,
      label: 'New Name',
      initialValue: entry.name,
      confirmLabel: 'Rename',
      validate: validateEntryName,
      onConfirm: async (next) => {
        if (next === entry.name) return;
        await vfsRename(entry.path, joinVfsPath(parentVfsPath(entry.path), next));
        notify(`Renamed to "${next}".`, 'success', 'files');
        refresh(cwd, trashView, query, deepSearch);
      },
    });
  };

  const handleDuplicate = async (entry: VfsEntry) => {
    const parent = parentVfsPath(entry.path);
    const dst = joinVfsPath(parent, makeDuplicateName(entry.name));
    try {
      await vfsCopy(entry.path, dst);
      playSound('sync');
      notify(`Duplicated "${entry.name}".`, 'success', 'files');
      refresh(cwd, trashView, query, deepSearch);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Duplicate failed.', 'error', 'files');
    }
  };

  const handlePasteHere = async () => {
    if (!clipboardOp || trashView) return;
    const dst = joinVfsPath(cwd, clipboardOp.entry.name);
    try {
      if (clipboardOp.mode === 'copy') {
        await vfsCopy(clipboardOp.entry.path, dst);
        notify(`Copied "${clipboardOp.entry.name}" to ${cwd}.`, 'success', 'files');
      } else {
        await vfsRename(clipboardOp.entry.path, dst);
        setClipboardOp(null);
        notify(`Moved "${clipboardOp.entry.name}" to ${cwd}.`, 'success', 'files');
      }
      playSound('sync');
      refresh(cwd, trashView, query, deepSearch);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Paste failed.', 'error', 'files');
    }
  };

  const handleDelete = (entry: VfsEntry) => {
    if (getScheme(entry.path) === 'home:/') {
      vfsMoveToTrash(entry.path)
        .then(() => {
          playSound('trash');
          notify(`Moved "${entry.name}" to Trash.`, 'info', 'files');
          refresh(cwd, trashView, query, deepSearch);
        })
        .catch((err) => {
          notify(err instanceof Error ? err.message : 'Could not move to Trash.', 'error', 'files');
        });
      return;
    }

    setConfirmConfig({
      title: `Delete "${entry.name}"?`,
      description: entry.isDirectory
        ? 'This folder and all files inside it will be permanently deleted.'
        : 'This file will be permanently removed from storage.',
      confirmLabel: 'Delete Permanently',
      danger: true,
      onConfirm: async () => {
        try {
          await vfsDelete(entry.path);
          playSound('trash');
          notify(`Deleted "${entry.name}".`, 'info', 'files');
          refresh(cwd, trashView, query, deepSearch);
        } catch (err) {
          notify(err instanceof Error ? err.message : 'Delete failed.', 'error', 'files');
        }
      },
    });
  };

  const handleMountLocal = async () => {
    try {
      const handle = await pickLocalFolder();
      setLocalMountName(handle.name);
      navigate('local:/');
      notify(`Mounted local folder "${handle.name}".`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not mount local folder.', 'warning');
    }
  };

  const getBaseline = (): Record<string, string> => {
    try {
      return JSON.parse(localStorage.getItem(BASELINE_STORAGE_KEY) || '{}');
    } catch {
      return {};
    }
  };

  const hashFileList = async (
    prefix: 'opfs:/' | 'home:/OPFS_Sync/',
    list: Array<{ relPath: string; path: string; size: number; mtime: number }>
  ): Promise<SyncFileMeta[]> => {
    const out: SyncFileMeta[] = [];
    for (const item of list) {
      const cacheKey = `${prefix}${item.relPath}`;
      const probe = await callWorker({ type: 'hash', cacheKey, size: item.size, mtime: item.mtime });
      let hash = probe.hash as string | null;
      if (!hash) {
        const buf = await vfsReadBuffer(item.path);
        const computed = await callWorker({ type: 'hash', cacheKey, size: item.size, mtime: item.mtime, buffer: buf }, [buf]);
        hash = computed.hash as string;
      }
      out.push({ relPath: item.relPath, size: item.size, mtime: item.mtime, hash });
    }
    return out;
  };

  const runSyncScan = async () => {
    setSyncBusy(true);
    try {
      await vfsMkdir('home:/OPFS_Sync').catch(() => {});
      const [localRaw, remoteRaw] = await Promise.all([
        vfsListRecursive('opfs:/'),
        vfsListRecursive('home:/OPFS_Sync'),
      ]);
      const [localMeta, remoteMeta] = await Promise.all([
        hashFileList('opfs:/', localRaw),
        hashFileList('home:/OPFS_Sync/', remoteRaw),
      ]);
      const result = await callWorker({
        type: 'diff',
        localFiles: localMeta,
        remoteFiles: remoteMeta,
        policy,
        propagateDeletes,
        baseline: getBaseline(),
      });
      setSyncPlan(result.items as SyncDiffItem[]);
      notify(`Scanned ${localMeta.length} local & ${remoteMeta.length} server files in worker.`, 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Sync scan failed.', 'error');
    } finally {
      setSyncBusy(false);
    }
  };

  const executeSync = async () => {
    if (syncPlan.length === 0) return;
    setSyncBusy(true);
    try {
      if (autoBackup) {
        const localRaw = await vfsListRecursive('opfs:/');
        if (localRaw.length > 0) {
          const files: Array<{ path: string; contentBase64: string }> = [];
          for (const f of localRaw) {
            if (f.size > 10 * 1024 * 1024) continue;
            const buf = await vfsReadBuffer(f.path);
            files.push({ path: f.relPath, contentBase64: await arrayBufferToBase64(buf) });
          }
          await createServerSnapshot('Pre-sync auto backup', files);
        }
      }

      let changed = 0;
      const nextBaseline: Record<string, string> = { ...getBaseline() };
      for (const item of syncPlan) {
        const localPath = `opfs:/${item.relPath}`;
        const remotePath = `home:/OPFS_Sync/${item.relPath}`;
        if (item.action === 'push' && item.local) {
          const buf = await vfsReadBuffer(localPath);
          await vfsWriteBuffer(remotePath, buf);
          nextBaseline[item.relPath] = item.local.hash;
          changed += 1;
        } else if (item.action === 'pull' && item.remote) {
          const buf = await vfsReadBuffer(remotePath);
          await vfsWriteBuffer(localPath, buf);
          nextBaseline[item.relPath] = item.remote.hash;
          changed += 1;
        } else if (item.action === 'delete-local') {
          await vfsDelete(localPath).catch(() => {});
          delete nextBaseline[item.relPath];
          changed += 1;
        } else if (item.action === 'delete-remote') {
          await vfsDelete(remotePath).catch(() => {});
          delete nextBaseline[item.relPath];
          changed += 1;
        } else if (item.action === 'equal' && item.local) {
          nextBaseline[item.relPath] = item.local.hash;
        }
      }
      localStorage.setItem(BASELINE_STORAGE_KEY, JSON.stringify(nextBaseline));
      playSound('sync');
      notify(`Sync complete (${changed} operations applied).`, 'success');
      setSyncPlan([]);
      await loadSnapshots();
      await refresh(cwd, trashView, query, deepSearch);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Sync failed.', 'error');
    } finally {
      setSyncBusy(false);
    }
  };

  const handleCreateSnapshot = async () => {
    setSyncBusy(true);
    try {
      const localRaw = await vfsListRecursive('opfs:/');
      const files: Array<{ path: string; contentBase64: string }> = [];
      for (const f of localRaw) {
        if (f.size > 10 * 1024 * 1024) continue;
        const buf = await vfsReadBuffer(f.path);
        files.push({ path: f.relPath, contentBase64: await arrayBufferToBase64(buf) });
      }
      await createServerSnapshot(snapLabel.trim() || 'Manual OPFS Backup', files);
      setSnapLabel('');
      playSound('sync');
      notify(`Snapshot saved (${files.length} files).`, 'success');
      await loadSnapshots();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Snapshot failed.', 'error');
    } finally {
      setSyncBusy(false);
    }
  };

  const handleRestoreSnapshot = (id: string) => {
    setConfirmConfig({
      title: 'Restore OPFS Snapshot?',
      description: 'Restoring this snapshot into browser OPFS will overwrite matching files.',
      confirmLabel: 'Restore Snapshot',
      danger: true,
      onConfirm: async () => {
        setSyncBusy(true);
        try {
          const count = await restoreServerSnapshot(id);
          playSound('sync');
          notify(`Restored ${count} file(s) to opfs:/.`, 'success', 'files');
          if (getScheme(cwd) === 'opfs:/') refresh(cwd, trashView, query, deepSearch);
        } catch (err) {
          notify(err instanceof Error ? err.message : 'Restore failed.', 'error', 'files');
        } finally {
          setSyncBusy(false);
        }
      },
    });
  };

  const schemes: Array<{ label: string; path: StorageScheme; sub: string }> = [
    { label: 'Home Storage', path: 'home:/', sub: 'Server user workspace' },
    { label: 'Browser OPFS', path: 'opfs:/', sub: 'Private fast origin disk' },
    { label: 'Local Disk', path: 'local:/', sub: localMountName || 'Mount host folder' },
  ];

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-3">
      <div>
        <div className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--nos-muted)]">
          Locations
        </div>
        <div className="space-y-1">
          {schemes.map((s) => {
            const active = !trashView && getScheme(cwd) === s.path;
            return (
              <button
                key={s.path}
                type="button"
                onClick={() => {
                  if (s.path === 'local:/' && !localMountName) {
                    handleMountLocal();
                  } else {
                    navigate(s.path);
                  }
                }}
                className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs transition-colors nos-touch-target ${
                  active ? 'bg-[var(--nos-primary)]/20 text-[var(--nos-text)]' : 'text-[var(--nos-muted)] hover:bg-white/8 hover:text-[var(--nos-text)]'
                }`}
              >
                <HardDrive className="h-4 w-4 shrink-0" />
                <div className="min-w-0">
                  <div className="truncate font-medium">{s.label}</div>
                  <div className="truncate text-[10px] opacity-70">{s.sub}</div>
                </div>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setTrashView(true);
              setMobileSheetOpen(false);
            }}
            className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs transition-colors nos-touch-target ${
              trashView ? 'bg-[var(--nos-primary)]/20 text-[var(--nos-text)]' : 'text-[var(--nos-muted)] hover:bg-white/8 hover:text-[var(--nos-text)]'
            }`}
          >
            <Trash2 className="h-4 w-4 shrink-0" />
            <div className="min-w-0">
              <div className="truncate font-medium">Trash</div>
              <div className="truncate text-[10px] opacity-70">Restore or purge items</div>
            </div>
          </button>
        </div>
      </div>

      <div>
        <div className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--nos-muted)]">
          Quick Folders
        </div>
        <div className="space-y-0.5">
          {['Desktop', 'Documents', 'Pictures', 'Music', 'Videos', 'Projects', 'OPFS_Sync'].map((folder) => (
            <button
              key={folder}
              type="button"
              onClick={() => navigate(`home:/${folder}`)}
              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs ${
                !trashView && cwd === `home:/${folder}`
                  ? 'bg-[var(--nos-primary)]/15 text-[var(--nos-text)]'
                  : 'text-[var(--nos-muted)] hover:bg-white/8 hover:text-[var(--nos-text)]'
              }`}
            >
              <Folder className="h-3.5 w-3.5 text-[var(--nos-primary)]" />
              {folder}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-auto space-y-2 border-t border-[var(--nos-border)] pt-3">
        <button type="button" onClick={handleMountLocal} className="nos-btn w-full text-xs">
          <HardDrive className="h-3.5 w-3.5" />
          {localMountName ? 'Change Local Folder' : 'Mount Local Folder'}
        </button>
        <button
          type="button"
          onClick={() => {
            setSyncPanelOpen(true);
            setMobileSheetOpen(false);
          }}
          className="nos-btn nos-btn-primary w-full text-xs"
        >
          <ArrowRightLeft className="h-3.5 w-3.5" />
          OPFS Sync & Backups
        </button>
      </div>
    </div>
  );

  const selectedEntry = entries.find((e) => e.path === selected) || null;
  const quickLookIdx = quickLookPath ? filtered.findIndex((e) => e.path === quickLookPath) : -1;
  const quickLookEntry = quickLookIdx >= 0 ? filtered[quickLookIdx] : null;
  const activeChanges = syncPlan.filter((p) => p.action !== 'equal').length;

  useEffect(() => {
    if (!isFocused) return;
    const onKey = (e: KeyboardEvent) => {
      if (editing || promptConfig || confirmConfig || syncPanelOpen || trashView) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return;
      }
      if (e.key === ' ') {
        if (quickLookPath) {
          e.preventDefault();
          setQuickLookPath(null);
        } else if (selectedEntry) {
          e.preventDefault();
          setQuickLookPath(selectedEntry.path);
        }
      } else if (e.key === 'Escape' && quickLookPath) {
        e.preventDefault();
        setQuickLookPath(null);
      } else if (quickLookPath && quickLookIdx >= 0) {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          if (quickLookIdx < filtered.length - 1) {
            e.preventDefault();
            const next = filtered[quickLookIdx + 1];
            setQuickLookPath(next.path);
            setSelected(next.path);
          }
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          if (quickLookIdx > 0) {
            e.preventDefault();
            const prev = filtered[quickLookIdx - 1];
            setQuickLookPath(prev.path);
            setSelected(prev.path);
          }
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFocused, editing, promptConfig, confirmConfig, syncPanelOpen, trashView, quickLookPath, quickLookIdx, selectedEntry, filtered]);

  return (
    <div
      className="relative flex h-full w-full overflow-hidden text-[var(--nos-text)]"
      onDragOver={(e) => {
        if (!trashView && e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          e.stopPropagation();
          setDropActive(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDropActive(false);
      }}
      onDrop={(e) => {
        if (!trashView && e.dataTransfer.files?.length) {
          e.preventDefault();
          e.stopPropagation();
          setDropActive(false);
          handleUploadFiles(e.dataTransfer.files);
        }
      }}
    >
      {dropActive && (
        <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-sm">
          <div className="nos-glass flex flex-col items-center gap-2 rounded-3xl px-8 py-6 text-center">
            <Upload className="h-7 w-7 text-[var(--nos-primary)]" />
            <div className="text-sm font-semibold">Drop files to upload to {cwd}</div>
          </div>
        </div>
      )}

      {!isMobile && (
        <aside className="min-h-0 w-56 shrink-0 overflow-y-auto overscroll-contain border-r border-[var(--nos-border)] bg-black/15">
          {renderSidebarContent()}
        </aside>
      )}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--nos-border)] bg-white/[0.02] px-3 py-2">
          {isMobile && (
            <button type="button" onClick={() => setMobileSheetOpen(true)} className="nos-btn px-2.5 py-2" title="Locations">
              <Menu className="h-4 w-4" />
            </button>
          )}
          {!trashView && (
            <button type="button" onClick={() => navigate(parentVfsPath(cwd))} className="nos-btn px-2.5" title="Up one folder">
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => refresh(cwd, trashView, query, deepSearch)}
            className="nos-btn px-2.5"
            title="Refresh"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>

          {/* Clickable Breadcrumbs */}
          <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto rounded-xl border border-[var(--nos-border)] bg-black/20 px-2 py-1 text-xs font-mono-tabular">
            {trashView ? (
              <span className="px-1 font-medium">home:/.Trash</span>
            ) : (
              breadcrumbs.map((bc, idx) => (
                <React.Fragment key={bc.path}>
                  {idx > 0 && <ChevronRight className="h-3 w-3 shrink-0 opacity-40" />}
                  <button
                    type="button"
                    onClick={() => navigate(bc.path)}
                    className={`shrink-0 rounded px-1.5 py-0.5 hover:bg-white/10 ${
                      idx === breadcrumbs.length - 1 ? 'font-semibold text-[var(--nos-text)]' : 'text-[var(--nos-muted)]'
                    }`}
                  >
                    {bc.label}
                  </button>
                </React.Fragment>
              ))
            )}
          </div>

          {!trashView ? (
            <>
              {clipboardOp && (
                <button
                  type="button"
                  onClick={handlePasteHere}
                  className="nos-btn nos-btn-primary px-2.5 text-[11px]"
                  title={`${clipboardOp.mode === 'copy' ? 'Paste copy' : 'Move'} "${clipboardOp.entry.name}" here`}
                >
                  <ClipboardPaste className="h-3.5 w-3.5" /> Paste
                </button>
              )}
              <input
                ref={uploadInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) handleUploadFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <button type="button" onClick={() => uploadInputRef.current?.click()} className="nos-btn px-2.5" title="Upload files">
                <Upload className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={handleNewFolder} className="nos-btn px-2.5" title="New folder">
                <FolderPlus className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={handleNewFile} className="nos-btn px-2.5" title="New file">
                <FilePlus2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode(viewMode === 'list' ? 'grid' : 'list')}
                className="nos-btn px-2.5"
                title="Toggle view"
              >
                {viewMode === 'list' ? <Grid className="h-3.5 w-3.5" /> : <List className="h-3.5 w-3.5" />}
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={trashItems.length === 0}
              onClick={() => {
                setConfirmConfig({
                  title: 'Empty Trash?',
                  description: `Permanently remove ${trashItems.length} item(s) from Trash? This cannot be undone.`,
                  confirmLabel: 'Empty Trash',
                  danger: true,
                  onConfirm: async () => {
                    await vfsEmptyTrash();
                    playSound('trash');
                    notify('Trash emptied.', 'info', 'files');
                    refresh(cwd, true, query, deepSearch);
                  },
                });
              }}
              className="nos-btn nos-btn-danger px-2.5 text-[11px]"
            >
              <Trash2 className="h-3.5 w-3.5" /> Empty Trash
            </button>
          )}
        </div>

        {/* Search & Sort Bar */}
        {!trashView && (
          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--nos-border)] px-3 py-1.5">
            <div className="relative flex-1 min-w-0 sm:min-w-[160px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--nos-muted)]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={deepSearch ? 'Search across entire drive…' : 'Filter current folder…'}
                className="nos-input py-1.5 pl-8 text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() => setDeepSearch((v) => !v)}
              className={`nos-btn py-1.5 px-2.5 text-[11px] ${deepSearch ? 'nos-btn-primary' : ''}`}
              title="Search subfolders recursively"
            >
              All Folders
            </button>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'name' | 'size' | 'mtime')}
              className="nos-input w-28 py-1.5 text-xs"
            >
              <option value="name">Name</option>
              <option value="size">Size</option>
              <option value="mtime">Modified</option>
            </select>
          </div>
        )}

        {/* Inline Antivirus Scan Result Banner */}
        {scanResult && !trashView && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-[11px] ${
              scanResult.scan.clean
                ? 'border-emerald-500/35 bg-emerald-500/10 text-[var(--nos-text-success)]'
                : 'border-red-500/40 bg-red-500/12 text-[var(--nos-text-danger)]'
            }`}
          >
            <div className="flex min-w-0 flex-1 items-center gap-2">
              {scanResult.scan.clean ? (
                <ShieldCheck className="h-4 w-4 shrink-0" />
              ) : (
                <ShieldAlert className="h-4 w-4 shrink-0" />
              )}
              <div className="min-w-0">
                <span className="font-semibold text-[var(--nos-text)]">{scanResult.name}</span>{' '}
                <span>
                  {scanResult.scan.clean
                    ? 'verified clean'
                    : scanResult.path.startsWith('home:/.nos/antivirus/vault/')
                      ? `auto-quarantined (${scanResult.scan.riskLevel.toUpperCase()}): ${scanResult.scan.findings[0]?.title}`
                      : `flagged (${scanResult.scan.riskLevel.toUpperCase()}): ${scanResult.scan.findings[0]?.title}`}
                </span>
                <span className="font-mono-tabular ml-2 text-[10px] text-[var(--nos-muted)]">
                  SHA-256 {scanResult.sha256.slice(0, 14)}…
                </span>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {!scanResult.scan.clean && !scanResult.path.startsWith('home:/.nos/antivirus/vault/') && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await antivirusService.quarantineVfsFile(scanResult.path, scanResult.scan.findings);
                      playSound('trash');
                      notify(`Quarantined "${scanResult.name}".`, 'success', 'files');
                      setScanResult(null);
                      refresh(cwd, trashView, query, deepSearch);
                    } catch (err) {
                      notify(err instanceof Error ? err.message : 'Quarantine failed.', 'error', 'files');
                    }
                  }}
                  className="nos-btn nos-btn-danger py-0.5 px-2 text-[10.5px]"
                >
                  <Archive className="h-3 w-3" /> Quarantine
                </button>
              )}
              <button
                type="button"
                onClick={() => openApp('security', { tab: 'antivirus' })}
                className="nos-btn py-0.5 px-2 text-[10.5px]"
              >
                Security Guard
              </button>
              <button
                type="button"
                onClick={() => setScanResult(null)}
                className="p-0.5 text-[var(--nos-muted)] hover:text-[var(--nos-text)]"
                aria-label="Dismiss scan result"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Directory or Trash Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
          {trashView ? (
            trashItems.length === 0 ? (
              <div className="flex h-48 flex-col items-center justify-center gap-2 text-xs text-[var(--nos-muted)]">
                <Trash2 className="h-8 w-8 opacity-40" />
                <p>Trash is empty.</p>
              </div>
            ) : (
              <div className="space-y-1.5">
                {trashItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--nos-border)] bg-white/[0.03] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {item.isDirectory ? (
                          <Folder className="h-4 w-4 shrink-0 text-[var(--nos-primary)]" />
                        ) : (
                          <FileIcon className="h-4 w-4 shrink-0 text-[var(--nos-muted)]" />
                        )}
                        <span className="truncate font-medium">{item.name}</span>
                      </div>
                      <div className="mt-0.5 truncate font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                        From {item.originalPath} · {item.isDirectory ? 'Folder' : formatBytes(item.size)} · Deleted{' '}
                        {new Date(item.deletedAt).toLocaleString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await vfsRestoreFromTrash(item.id);
                            playSound('sync');
                            notify(`Restored to ${res.restoredPath}`, 'success', 'files');
                            refresh(cwd, true, query, deepSearch);
                          } catch (err) {
                            notify(err instanceof Error ? err.message : 'Restore failed.', 'error');
                          }
                        }}
                        className="nos-btn nos-btn-primary py-1 px-2.5 text-[11px]"
                      >
                        <RotateCcw className="h-3 w-3" /> Restore
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmConfig({
                            title: `Delete "${item.name}" forever?`,
                            description: 'This item will be permanently removed from Trash. This cannot be undone.',
                            confirmLabel: 'Delete Forever',
                            danger: true,
                            onConfirm: async () => {
                              try {
                                await vfsEmptyTrash(item.id);
                                playSound('trash');
                                notify(`Permanently deleted "${item.name}".`, 'info', 'files');
                                refresh(cwd, true, query, deepSearch);
                              } catch (err) {
                                notify(err instanceof Error ? err.message : 'Delete failed.', 'error', 'files');
                              }
                            },
                          });
                        }}
                        className="nos-btn nos-btn-danger min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 justify-center py-1.5 px-2.5 sm:py-1 sm:px-2 text-[11px]"
                        title="Delete forever"
                        aria-label={`Delete ${item.name} forever`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : error ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-xs text-red-400">
              <p>{error}</p>
              <button type="button" onClick={() => navigate('home:/')} className="nos-btn">
                <ArrowLeft className="h-3.5 w-3.5" /> Return to home:/
              </button>
            </div>
          ) : loading && entries.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--nos-muted)]">Loading directory…</div>
          ) : filtered.length === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center gap-2 text-xs text-[var(--nos-muted)]">
              <Folder className="h-8 w-8 opacity-40" />
              <p>{deepSearch && query.trim() ? 'No matching files found.' : 'This folder is empty.'}</p>
            </div>
          ) : viewMode === 'grid' ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2.5">
              {filtered.map((entry) => (
                <button
                  key={entry.path}
                  type="button"
                  onClick={() => setSelected(entry.path)}
                  onDoubleClick={() => handleOpenEntry(entry)}
                  className={`flex flex-col items-center gap-1.5 rounded-2xl border p-3 text-center transition-colors ${
                    selected === entry.path
                      ? 'border-[var(--nos-primary)] bg-[var(--nos-primary)]/15'
                      : 'border-transparent hover:bg-white/8'
                  }`}
                >
                  {entry.isDirectory ? (
                    <Folder className="h-8 w-8 text-[var(--nos-primary)]" />
                  ) : (
                    <FileIcon className="h-8 w-8 text-[var(--nos-muted)]" />
                  )}
                  <span className="w-full truncate text-xs">{entry.name}</span>
                  {!entry.isDirectory && (
                    <span className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                      {formatBytes(entry.size)}
                    </span>
                  )}
                </button>
              ))}
            </div>
          ) : (
            <div className="space-y-0.5">
              {filtered.map((entry) => (
                <div
                  key={entry.path}
                  onClick={() => setSelected(entry.path)}
                  onDoubleClick={() => handleOpenEntry(entry)}
                  className={`flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-xs transition-colors ${
                    selected === entry.path
                      ? 'bg-[var(--nos-primary)]/18 text-[var(--nos-text)]'
                      : 'hover:bg-white/8'
                  }`}
                >
                  {entry.isDirectory ? (
                    <Folder className="h-4 w-4 shrink-0 text-[var(--nos-primary)]" />
                  ) : (
                    <FileIcon className="h-4 w-4 shrink-0 text-[var(--nos-muted)]" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{entry.name}</div>
                    {deepSearch && query.trim() && (
                      <div className="truncate font-mono-tabular text-[10px] text-[var(--nos-muted)]">{entry.path}</div>
                    )}
                  </div>
                  <span className="hidden sm:inline font-mono-tabular w-20 text-right text-[11px] text-[var(--nos-muted)]">
                    {entry.isDirectory ? 'Folder' : formatBytes(entry.size)}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleOpenEntry(entry);
                    }}
                    className="rounded-lg p-1 text-[var(--nos-muted)] hover:bg-white/10 hover:text-[var(--nos-text)]"
                    title="Open"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nos-border)] bg-black/15 px-3 py-2 text-xs">
          <span className="font-mono-tabular text-[var(--nos-muted)]">
            {trashView ? `${trashItems.length} item(s) in Trash` : `${filtered.length} item(s)`}
            {clipboardOp ? ` · Clipboard: ${clipboardOp.mode} ${clipboardOp.entry.name}` : ''}
          </span>
          {!trashView && selectedEntry && (
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setQuickLookPath(selectedEntry.path)}
                className="nos-btn nos-btn-primary py-1 px-2 text-xs"
                title="Quick Look preview (Space)"
                aria-label="Quick Look preview"
              >
                <Eye className="h-3 w-3" /> Preview
              </button>
              <button
                type="button"
                onClick={async () => {
                  await clipboardService.copyText(selectedEntry.path, 'Files');
                  notify(`Copied path: ${selectedEntry.path}`, 'success');
                }}
                className="nos-btn py-1 px-2 text-xs"
                title="Copy VFS path"
              >
                <Copy className="h-3 w-3" /> Path
              </button>
              <button
                type="button"
                onClick={() => {
                  setClipboardOp({ mode: 'copy', entry: selectedEntry });
                  notify(`Ready to paste copy of "${selectedEntry.name}".`, 'info');
                }}
                className="nos-btn py-1 px-2 text-xs"
              >
                Copy
              </button>
              <button
                type="button"
                onClick={() => {
                  setClipboardOp({ mode: 'cut', entry: selectedEntry });
                  notify(`Ready to move "${selectedEntry.name}".`, 'info');
                }}
                className="nos-btn py-1 px-2 text-xs"
              >
                <Scissors className="h-3 w-3" /> Cut
              </button>
              <button type="button" onClick={() => handleDuplicate(selectedEntry)} className="nos-btn py-1 px-2 text-xs">
                Duplicate
              </button>
              {!selectedEntry.isDirectory && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleScanEntry(selectedEntry)}
                    className="nos-btn py-1 px-2 text-xs"
                    title="Scan file signatures & SHA-256"
                  >
                    <ShieldCheck className="h-3 w-3 text-[var(--nos-text-success)]" /> Scan
                  </button>
                  <button type="button" onClick={() => handleQuickEdit(selectedEntry)} className="nos-btn py-1 px-2 text-xs">
                    <Edit3 className="h-3 w-3" /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => vfsDownloadToHost(selectedEntry.path).catch((err) => notify(err instanceof Error ? err.message : 'Download failed.', 'error'))}
                    className="nos-btn py-1 px-2 text-xs"
                    title="Download to host computer"
                  >
                    <Download className="h-3 w-3" />
                  </button>
                </>
              )}
              <button type="button" onClick={() => handleRename(selectedEntry)} className="nos-btn py-1 px-2 text-xs">
                Rename
              </button>
              <button type="button" onClick={() => handleDelete(selectedEntry)} className="nos-btn nos-btn-danger py-1 px-2 text-xs">
                <Trash2 className="h-3 w-3" /> {getScheme(selectedEntry.path) === 'home:/' ? 'Trash' : 'Delete'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Slide-Up Locations Sheet */}
      {isMobile && mobileSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/50 backdrop-blur-sm"
          onClick={() => setMobileSheetOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="nos-glass-strong w-full max-h-[75vh] overflow-y-auto rounded-t-3xl pb-6"
          >
            <div className="flex items-center justify-between border-b border-[var(--nos-border)] px-4 py-3">
              <span className="text-sm font-semibold">Storage & Sync</span>
              <button type="button" onClick={() => setMobileSheetOpen(false)} className="p-1">
                <X className="h-4 w-4" />
              </button>
            </div>
            {renderSidebarContent()}
          </div>
        </div>
      )}

      {/* Quick Text Editor Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="nos-glass-strong flex h-[78vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl">
            <div className="flex items-center justify-between border-b border-[var(--nos-border)] px-4 py-2.5">
              <span className="truncate font-mono-tabular text-xs font-medium">{editing.path}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={editing.saving}
                  onClick={handleSaveEdit}
                  className="nos-btn nos-btn-primary py-1 text-xs"
                >
                  <Save className="h-3.5 w-3.5" /> {editing.saving ? 'Saving…' : 'Save'}
                </button>
                <button type="button" onClick={() => setEditing(null)} className="nos-btn py-1 px-2">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <textarea
              value={editing.content}
              onChange={(e) => setEditing({ ...editing, content: e.target.value })}
              className="flex-1 resize-none bg-black/20 p-4 font-mono-tabular text-xs leading-relaxed text-[var(--nos-text)] outline-none select-text"
            />
          </div>
        </div>
      )}

      {/* OPFS ↔ Server Sync & Snapshot Drawer */}
      {syncPanelOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="nos-glass-strong flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl">
            <div className="flex items-center justify-between border-b border-[var(--nos-border)] px-5 py-3.5">
              <div className="flex items-center gap-2">
                <ArrowRightLeft className="h-4 w-4 text-[var(--nos-primary)]" />
                <h3 className="text-sm font-semibold">OPFS ↔ Server Sync & Snapshots</h3>
              </div>
              <button type="button" onClick={() => setSyncPanelOpen(false)} className="nos-btn p-1.5">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-5 overflow-y-auto p-5 text-xs">
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--nos-muted)]">Conflict Policy</label>
                  <select
                    value={policy}
                    onChange={(e) => setPolicy(e.target.value as ConflictPolicy)}
                    className="nos-input text-xs"
                  >
                    <option value="newer">Keep newer file</option>
                    <option value="local">Prefer OPFS (local)</option>
                    <option value="remote">Prefer Server</option>
                  </select>
                </div>
                <div className="pt-5">
                  <OsCheckbox
                    checked={propagateDeletes}
                    onChange={setPropagateDeletes}
                    label="Propagate deletes"
                  />
                </div>
                <div className="pt-5">
                  <OsCheckbox
                    checked={autoBackup}
                    onChange={setAutoBackup}
                    label="Pre-sync auto snapshot"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={syncBusy} onClick={runSyncScan} className="nos-btn">
                  <RefreshCw className={`h-3.5 w-3.5 ${syncBusy ? 'animate-spin' : ''}`} />
                  Scan Diff (Web Worker)
                </button>
                <button
                  type="button"
                  disabled={syncBusy || activeChanges === 0}
                  onClick={executeSync}
                  className="nos-btn nos-btn-primary"
                >
                  Apply Sync ({activeChanges})
                </button>
              </div>

              {syncPlan.length > 0 && (
                <div className="max-h-44 overflow-y-auto rounded-xl border border-[var(--nos-border)] bg-black/25 p-2 space-y-1">
                  {syncPlan.map((item) => (
                    <div key={item.relPath} className="flex items-center justify-between gap-2 rounded-lg px-2 py-1">
                      <span className="truncate font-mono-tabular">{item.relPath}</span>
                      <span className="shrink-0 text-[10px] font-medium text-[var(--nos-primary)]">
                        {item.action.toUpperCase()} · {item.reason}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="border-t border-[var(--nos-border)] pt-4">
                <div className="mb-3 flex items-center gap-2">
                  <History className="h-4 w-4 text-[var(--nos-primary)]" />
                  <h4 className="font-semibold">Server Snapshots (home:/.nos-sync/snapshots)</h4>
                </div>
                <div className="mb-3 flex gap-2">
                  <input
                    type="text"
                    value={snapLabel}
                    onChange={(e) => setSnapLabel(e.target.value)}
                    placeholder="Snapshot label (optional)"
                    className="nos-input flex-1 text-xs"
                  />
                  <button type="button" disabled={syncBusy} onClick={handleCreateSnapshot} className="nos-btn nos-btn-primary">
                    Backup Now
                  </button>
                </div>
                {snapshots.length === 0 ? (
                  <p className="text-[var(--nos-muted)]">No snapshots created yet.</p>
                ) : (
                  <div className="space-y-1.5">
                    {snapshots.map((snap) => (
                      <div key={snap.id} className="flex items-center justify-between gap-2 rounded-xl border border-[var(--nos-border)] bg-white/5 px-3 py-2">
                        <div className="min-w-0">
                          <div className="truncate font-medium">{snap.label}</div>
                          <div className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                            {new Date(snap.createdAt).toLocaleString()} · {snap.fileCount} files · {formatBytes(snap.totalBytes)}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button type="button" onClick={() => handleRestoreSnapshot(snap.id)} className="nos-btn py-1 px-2">
                            <RotateCcw className="h-3 w-3" /> Restore
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteServerSnapshot(snap.id);
                              loadSnapshots();
                            }}
                            className="nos-btn nos-btn-danger py-1 px-2"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <QuickLookModal
        entry={quickLookEntry}
        initialQuery={query}
        hasPrev={quickLookIdx > 0}
        hasNext={quickLookIdx >= 0 && quickLookIdx < filtered.length - 1}
        onPrev={() => {
          if (quickLookIdx > 0) {
            const prev = filtered[quickLookIdx - 1];
            setQuickLookPath(prev.path);
            setSelected(prev.path);
          }
        }}
        onNext={() => {
          if (quickLookIdx >= 0 && quickLookIdx < filtered.length - 1) {
            const next = filtered[quickLookIdx + 1];
            setQuickLookPath(next.path);
            setSelected(next.path);
          }
        }}
        onClose={() => setQuickLookPath(null)}
        onOpen={(entry) => {
          setQuickLookPath(null);
          void handleOpenEntry(entry);
        }}
        onNotify={(msg, level) => notify(msg, level, 'files')}
      />
      <OsPromptDialog config={promptConfig} onClose={() => setPromptConfig(null)} />
      <OsConfirmDialog config={confirmConfig} onClose={() => setConfirmConfig(null)} />
    </div>
  );
};

export default FilesApp;
