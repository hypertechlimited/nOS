import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Columns2,
  File as FileIcon,
  FileCode2,
  FileJson,
  FilePlus2,
  FileText,
  FolderOpen,
  FolderTree,
  GitBranch,
  PanelBottomClose,
  PanelBottomOpen,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { CodeEditorSurface, type EditorCursorState } from '../editor/CodeEditorSurface';
import { OsConfirmDialog, OsPromptDialog, type OsConfirmConfig, type OsPromptConfig } from '../OsDialog';
import {
  checkLightweightProblems,
  CODE_LANGUAGE_OPTIONS,
  detectLanguageFromPath,
  getLanguageLabel,
  type CodeLanguageId,
} from '../../lib/codeHighlighter';
import { vfsList, vfsReadText, vfsWriteText } from '../../lib/vfs';
import { nativeKernel } from '../../services/kernel';
import type { VfsEntry } from '../../types/os';
import {
  ATOM_PROJECT_TEMPLATES,
  type AtomProjectTemplate,
  type VirtualProjectFile,
} from './atomProjects';
import { searchProjectFiles, STUDIO_EXTENSION_REGISTRY } from './studioExtensions';
import { buildDefaultEcosystemManifest } from '../../core/ecosystemManifest';

export interface RpcLogEntry {
  ts: number;
  dir: 'in' | 'out' | 'err';
  method: string;
  detail: string;
}

interface AtomWorkspaceProps {
  files: VirtualProjectFile[];
  onFilesChange: (next: VirtualProjectFile[]) => void;
  activeTemplateId: string;
  onSelectTemplate: (tpl: AtomProjectTemplate) => void;
  previewSrcDoc: string;
  previewKey: number;
  onRunPreview: () => void;
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
  scheme: 'light' | 'dark';
  logs: RpcLogEntry[];
  onClearLogs: () => void;
  onExportPkg: () => void;
  isFocused: boolean;
  initialVfsPath?: string;
  notify: (msg: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

type RightPaneMode = 'preview' | 'split' | 'none';
type BottomDockTab = 'console' | 'problems' | 'search' | 'extensions' | 'terminal';
type SidebarTab = 'project' | 'vfs';

function fileIconColor(path: string): string {
  const lang = detectLanguageFromPath(path);
  switch (lang) {
    case 'html':
      return 'text-orange-400';
    case 'css':
      return 'text-sky-400';
    case 'javascript':
      return 'text-amber-300';
    case 'typescript':
      return 'text-blue-400';
    case 'json':
      return 'text-emerald-400';
    case 'markdown':
      return 'text-[var(--nos-primary)]';
    default:
      return 'text-[var(--nos-muted)]';
  }
}

function FileGlyph({ path }: { path: string }) {
  const lang = detectLanguageFromPath(path);
  const cls = `h-3.5 w-3.5 shrink-0 ${fileIconColor(path)}`;
  if (lang === 'json') return <FileJson className={cls} />;
  if (lang === 'markdown' || lang === 'plaintext') return <FileText className={cls} />;
  if (lang === 'html' || lang === 'css' || lang === 'javascript' || lang === 'typescript' || lang === 'rust' || lang === 'python') {
    return <FileCode2 className={cls} />;
  }
  return <FileIcon className={cls} />;
}

export const AtomWorkspace: React.FC<AtomWorkspaceProps> = ({
  files,
  onFilesChange,
  activeTemplateId,
  onSelectTemplate,
  previewSrcDoc,
  previewKey,
  onRunPreview,
  iframeRef,
  scheme,
  logs,
  onClearLogs,
  onExportPkg,
  isFocused,
  initialVfsPath,
  notify,
}) => {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('project');
  const [rightPane, setRightPane] = useState<RightPaneMode>('preview');
  const [bottomOpen, setBottomOpen] = useState(true);
  const [bottomTab, setBottomTab] = useState<BottomDockTab>('console');
  const [openPaths, setOpenPaths] = useState<string[]>(() =>
    files.slice(0, Math.min(3, files.length)).map((f) => f.path)
  );
  const [activePath, setActivePath] = useState<string>(() => files[0]?.path ?? 'index.html');
  const [splitPath, setSplitPath] = useState<string>(() => files[1]?.path ?? files[0]?.path ?? 'index.html');
  const [langOverrides, setLangOverrides] = useState<Record<string, CodeLanguageId>>({});
  const [cursor, setCursor] = useState<EditorCursorState>({ line: 1, col: 1, selChars: 0 });
  const [jumpRequest, setJumpRequest] = useState<{ line: number; nonce: number } | null>(null);
  const [fontSize, setFontSize] = useState(12.5);

  // VFS browser state inside Tree View
  const [vfsDir, setVfsDir] = useState('home:/Projects');
  const [vfsEntries, setVfsEntries] = useState<VfsEntry[]>([]);
  const [vfsError, setVfsError] = useState<string | null>(null);

  // Atom Fuzzy Finder / Command Palette (Ctrl/Cmd + P)
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const paletteInputRef = useRef<HTMLInputElement | null>(null);

  // Embedded terminal runner
  const [termInput, setTermInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [termLines, setTermLines] = useState<Array<{ kind: 'in' | 'out' | 'err'; text: string }>>([
    { kind: 'out', text: 'nOS Studio Shell — type "help" for available commands.' },
  ]);

  // Dialogs (zero window.prompt / window.confirm)
  const [promptConfig, setPromptConfig] = useState<OsPromptConfig | null>(null);
  const [confirmConfig, setConfirmConfig] = useState<OsConfirmConfig | null>(null);
  const loadedInitialVfsRef = useRef<string>('');

  // Keep activePath & openPaths synced when project template switches
  useEffect(() => {
    const exists = files.some((f) => f.path === activePath);
    if (!exists && files.length > 0) {
      setActivePath(files[0].path);
      setOpenPaths(files.slice(0, Math.min(3, files.length)).map((f) => f.path));
      setSplitPath(files[1]?.path ?? files[0].path);
    }
  }, [files, activePath]);

  const openFileTab = useCallback((path: string) => {
    setOpenPaths((prev) => (prev.includes(path) ? prev : [...prev, path]));
    setActivePath(path);
  }, []);

  const openVfsFile = useCallback(
    async (vfsPath: string) => {
      try {
        const text = await vfsReadText(vfsPath);
        const name = vfsPath.split('/').pop() || vfsPath;
        const existing = files.find((f) => f.vfsPath === vfsPath || f.path === name);
        if (existing) {
          onFilesChange(
            files.map((f) => (f.path === existing.path ? { ...f, content: text, dirty: false, vfsPath } : f))
          );
          openFileTab(existing.path);
        } else {
          const nextFile: VirtualProjectFile = { path: name, content: text, dirty: false, vfsPath };
          onFilesChange([...files, nextFile]);
          openFileTab(name);
        }
        notify(`Opened ${vfsPath}`, 'info');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Unable to open VFS file.', 'error');
      }
    },
    [files, onFilesChange, openFileTab, notify]
  );

  // If launched from Textpad with args.path, load that file once
  useEffect(() => {
    if (!initialVfsPath || loadedInitialVfsRef.current === initialVfsPath) return;
    loadedInitialVfsRef.current = initialVfsPath;
    void openVfsFile(initialVfsPath);
  }, [initialVfsPath, openVfsFile]);

  const refreshVfsDir = useCallback(async (dir: string) => {
    try {
      const list = await vfsList(dir);
      setVfsEntries(list.sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name)));
      setVfsError(null);
    } catch {
      try {
        const fallback = await vfsList('home:/');
        setVfsDir('home:/');
        setVfsEntries(fallback.sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name)));
        setVfsError(null);
      } catch {
        setVfsError('Unable to read VFS directory.');
      }
    }
  }, []);

  useEffect(() => {
    if (sidebarOpen && sidebarTab === 'vfs') {
      void refreshVfsDir(vfsDir);
    }
  }, [sidebarOpen, sidebarTab, vfsDir, refreshVfsDir]);

  const activeFile = useMemo(() => files.find((f) => f.path === activePath) ?? files[0], [files, activePath]);
  const splitFile = useMemo(() => files.find((f) => f.path === splitPath) ?? files[0], [files, splitPath]);

  const activeLang: CodeLanguageId = activeFile
    ? langOverrides[activeFile.path] ?? detectLanguageFromPath(activeFile.path)
    : 'plaintext';
  const splitLang: CodeLanguageId = splitFile
    ? langOverrides[splitFile.path] ?? detectLanguageFromPath(splitFile.path)
    : 'plaintext';

  // Aggregate lightweight diagnostics across all project files
  const allProblems = useMemo(() => {
    const list: Array<{ path: string; line: number; column: number; severity: 'error' | 'warning'; message: string }> = [];
    for (const f of files) {
      const lang = langOverrides[f.path] ?? detectLanguageFromPath(f.path);
      const found = checkLightweightProblems(f.content, lang);
      for (const p of found) {
        list.push({ path: f.path, ...p });
      }
    }
    return list;
  }, [files, langOverrides]);

  const activeProblemLines = useMemo(() => {
    const s = new Set<number>();
    if (!activeFile) return s;
    for (const p of allProblems) {
      if (p.path === activeFile.path && p.severity === 'error') s.add(p.line);
    }
    return s;
  }, [allProblems, activeFile]);

  const dirtyCount = useMemo(() => files.filter((f) => f.dirty).length, [files]);
  const searchHits = useMemo(() => searchProjectFiles(files, searchQuery), [files, searchQuery]);

  const saveAllFiles = useCallback(async () => {
    const dirty = files.filter((f) => f.dirty);
    if (dirty.length === 0) {
      notify('All workspace files are already saved.', 'info');
      return;
    }
    for (const f of dirty) {
      if (f.vfsPath) {
        try {
          await vfsWriteText(f.vfsPath, f.content);
        } catch (err) {
          notify(err instanceof Error ? err.message : `Failed saving ${f.vfsPath}`, 'error');
          return;
        }
      }
    }
    onFilesChange(files.map((f) => ({ ...f, dirty: false })));
    onRunPreview();
    notify(`Saved ${dirty.length} modified file(s).`, 'success');
  }, [files, onFilesChange, onRunPreview, notify]);

  const generateEcosystemManifestFile = useCallback(() => {
    const manifestName = 'nos.app.json';
    const existing = files.find((f) => f.path === manifestName);
    if (existing) {
      openFileTab(manifestName);
      notify('Opened existing nos.app.json manifest.', 'info');
      return;
    }
    const tpl = ATOM_PROJECT_TEMPLATES.find((t) => t.id === activeTemplateId) || ATOM_PROJECT_TEMPLATES[0];
    const doc = buildDefaultEcosystemManifest(tpl.id, tpl.name, '1.0.0');
    onFilesChange([...files, { path: manifestName, content: JSON.stringify(doc, null, 2), dirty: true }]);
    openFileTab(manifestName);
    notify('Generated universal nos.app.json manifest (nos-app-v2).', 'success');
  }, [files, activeTemplateId, onFilesChange, openFileTab, notify]);

  const updateFileContent = useCallback(
    (path: string, content: string) => {
      onFilesChange(files.map((f) => (f.path === path ? { ...f, content, dirty: true } : f)));
    },
    [files, onFilesChange]
  );

  const saveActiveFile = useCallback(async () => {
    if (!activeFile) return;
    if (activeFile.vfsPath) {
      try {
        await vfsWriteText(activeFile.vfsPath, activeFile.content);
        onFilesChange(files.map((f) => (f.path === activeFile.path ? { ...f, dirty: false } : f)));
        notify(`Saved ${activeFile.vfsPath}`, 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'VFS save failed.', 'error');
      }
      return;
    }
    onFilesChange(files.map((f) => (f.path === activeFile.path ? { ...f, dirty: false } : f)));
    onRunPreview();
    notify(`Saved ${activeFile.path} & refreshed preview.`, 'success');
  }, [activeFile, files, onFilesChange, onRunPreview, notify]);

  const closeTab = (path: string) => {
    const next = openPaths.filter((p) => p !== path);
    setOpenPaths(next);
    if (activePath === path && next.length > 0) {
      setActivePath(next[next.length - 1]);
    }
  };

  const handleNewFile = useCallback(() => {
    setPromptConfig({
      title: 'New Project File',
      description: 'Create a file inside the current Dev Studio workspace (e.g. utils.js, style.css, data.json).',
      label: 'File Name',
      initialValue: 'helper.js',
      placeholder: 'helper.js',
      confirmLabel: 'Create File',
      validate: (v) => {
        const clean = v.trim();
        if (!clean) return 'File name cannot be empty.';
        if (files.some((f) => f.path === clean)) return 'A file with that name already exists.';
        if (clean.includes('..')) return 'Invalid relative path.';
        return null;
      },
      onConfirm: (val) => {
        const clean = val.trim();
        onFilesChange([...files, { path: clean, content: '', dirty: true }]);
        openFileTab(clean);
        notify(`Created ${clean}`, 'success');
      },
    });
  }, [files, onFilesChange, openFileTab, notify]);

  const handleDeleteFile = (path: string) => {
    if (files.length <= 1) {
      notify('Project must keep at least one file.', 'warning');
      return;
    }
    setConfirmConfig({
      title: 'Delete File?',
      description: `Remove "${path}" from this Dev Studio workspace?`,
      confirmLabel: 'Delete',
      danger: true,
      onConfirm: () => {
        const nextFiles = files.filter((f) => f.path !== path);
        onFilesChange(nextFiles);
        const nextTabs = openPaths.filter((p) => p !== path);
        setOpenPaths(nextTabs.length > 0 ? nextTabs : [nextFiles[0].path]);
        if (activePath === path) setActivePath(nextTabs[0] ?? nextFiles[0].path);
        notify(`Deleted ${path}`, 'info');
      },
    });
  };

  const handleFormatActive = useCallback(() => {
    if (!activeFile) return;
    if (activeLang === 'json') {
      try {
        const formatted = JSON.stringify(JSON.parse(activeFile.content), null, 2);
        updateFileContent(activeFile.path, formatted);
        notify('Formatted JSON file.', 'success');
      } catch {
        notify('File contains invalid JSON.', 'warning');
      }
    } else {
      notify('Auto-format currently supports JSON files.', 'info');
    }
  }, [activeFile, activeLang, updateFileContent, notify]);

  // Ctrl/Cmd + P Fuzzy Finder inside Dev Studio
  useEffect(() => {
    if (!isFocused) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        e.stopPropagation();
        setPaletteOpen((v) => !v);
        setPaletteQuery('');
        requestAnimationFrame(() => paletteInputRef.current?.focus({ preventScroll: true }));
      } else if (e.key === 'Escape' && paletteOpen) {
        setPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isFocused, paletteOpen]);

  const paletteItems = useMemo(() => {
    const q = paletteQuery.trim().toLowerCase();
    const fileItems = files.map((f) => ({
      id: `file:${f.path}`,
      kind: 'File' as const,
      label: f.path,
      detail: getLanguageLabel(langOverrides[f.path] ?? detectLanguageFromPath(f.path)),
      action: () => openFileTab(f.path),
    }));
    const cmdItems = [
      { id: 'cmd:new', kind: 'Cmd' as const, label: 'New File', detail: 'Create project file', action: handleNewFile },
      { id: 'cmd:run', kind: 'Cmd' as const, label: 'Run Preview', detail: 'Rebuild & refresh sandbox', action: onRunPreview },
      { id: 'cmd:split', kind: 'Cmd' as const, label: 'Split Pane Side-by-Side', detail: 'Toggle code + code view', action: () => setRightPane((p) => (p === 'split' ? 'preview' : 'split')) },
      { id: 'cmd:tree', kind: 'Cmd' as const, label: 'Toggle Tree View', detail: 'Show / hide left sidebar', action: () => setSidebarOpen((v) => !v) },
      { id: 'cmd:dock', kind: 'Cmd' as const, label: 'Toggle Bottom Dock', detail: 'Console, Problems, Terminal', action: () => setBottomOpen((v) => !v) },
      { id: 'cmd:fmt', kind: 'Cmd' as const, label: 'Format JSON', detail: 'Pretty-print active JSON', action: handleFormatActive },
      { id: 'cmd:saveall', kind: 'Cmd' as const, label: 'Save All Files', detail: 'Persist all modified tabs', action: () => void saveAllFiles() },
      { id: 'cmd:search', kind: 'Cmd' as const, label: 'Search Across Project', detail: 'Open multi-file search tab', action: () => { setBottomOpen(true); setBottomTab('search'); } },
      { id: 'cmd:ext', kind: 'Cmd' as const, label: 'Open Extensions & LSP Bridge', detail: 'Inspect native & built-in adapters', action: () => { setBottomOpen(true); setBottomTab('extensions'); } },
      { id: 'cmd:manifest', kind: 'Cmd' as const, label: 'Generate nos.app.json', detail: 'Add universal ecosystem manifest', action: generateEcosystemManifestFile },
      { id: 'cmd:export', kind: 'Cmd' as const, label: 'Export .nospkg', detail: 'Download installable package', action: onExportPkg },
    ];
    const all = [...fileItems, ...cmdItems];
    if (!q) return all;
    return all.filter((item) => item.label.toLowerCase().includes(q) || item.detail.toLowerCase().includes(q));
  }, [paletteQuery, files, langOverrides, openFileTab, handleNewFile, onRunPreview, handleFormatActive, saveAllFiles, generateEcosystemManifestFile, onExportPkg]);

  // Embedded terminal command runner
  const runTerminalCommand = async (raw: string) => {
    const cmd = raw.trim();
    if (!cmd) return;
    setTermLines((prev) => [...prev, { kind: 'in', text: `$ ${cmd}` }]);
    const [head, ...rest] = cmd.split(/\s+/);
    const arg = rest.join(' ');

    if (head === 'clear') {
      setTermLines([]);
      return;
    }
    if (head === 'help') {
      setTermLines((prev) => [
        ...prev,
        { kind: 'out', text: 'Commands: help, files, ls [path], cat <path>, kernel, echo <text>, run, clear' },
      ]);
      return;
    }
    if (head === 'files') {
      setTermLines((prev) => [
        ...prev,
        { kind: 'out', text: files.map((f) => `${f.dirty ? '*' : ' '} ${f.path} (${f.content.length} B)`).join('\n') },
      ]);
      return;
    }
    if (head === 'run') {
      onRunPreview();
      setTermLines((prev) => [...prev, { kind: 'out', text: 'Sandbox preview rebuilt.' }]);
      return;
    }
    if (head === 'echo') {
      setTermLines((prev) => [...prev, { kind: 'out', text: arg }]);
      return;
    }
    if (head === 'kernel') {
      const procs = nativeKernel.getProcesses();
      const eff = nativeKernel.getEfficiencySummary();
      const mem = nativeKernel.getMemoryStats();
      const ticks = nativeKernel.getSchedulerTicks();
      setTermLines((prev) => [
        ...prev,
        {
          kind: 'out',
          text: `procs=${procs.length} profile=${eff.profile} mem=${mem.utilizationPct}% (${mem.usedPages}/${mem.totalPages}p) ticks=${ticks}`,
        },
      ]);
      return;
    }
    if (head === 'ls') {
      try {
        const list = await vfsList(arg || vfsDir);
        setTermLines((prev) => [
          ...prev,
          { kind: 'out', text: list.map((e) => (e.isDirectory ? `${e.name}/` : e.name)).join('  ') || '(empty)' },
        ]);
      } catch (err) {
        setTermLines((prev) => [...prev, { kind: 'err', text: err instanceof Error ? err.message : 'ls failed' }]);
      }
      return;
    }
    if (head === 'cat') {
      const local = files.find((f) => f.path === arg);
      if (local) {
        setTermLines((prev) => [...prev, { kind: 'out', text: local.content.slice(0, 600) }]);
        return;
      }
      try {
        const txt = await vfsReadText(arg);
        setTermLines((prev) => [...prev, { kind: 'out', text: txt.slice(0, 600) }]);
      } catch (err) {
        setTermLines((prev) => [...prev, { kind: 'err', text: err instanceof Error ? err.message : 'File not found' }]);
      }
      return;
    }
    setTermLines((prev) => [...prev, { kind: 'err', text: `Unknown command: ${head}. Type "help".` }]);
  };

  const errorCount = allProblems.filter((p) => p.severity === 'error').length;

  return (
    <div className="relative flex h-full min-h-[420px] flex-col overflow-hidden text-xs">
      {/* Main Horizontal Split: Tree View | Editor Panes | Preview / Split Code */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Tree View Sidebar */}
        {sidebarOpen && (
          <aside className="hidden sm:flex w-52 shrink-0 flex-col border-r border-[var(--nos-border)] bg-[var(--nos-code-bg)]/45">
            {/* Project Starter Selector */}
            <div className="border-b border-[var(--nos-border)] p-2 space-y-1.5">
              <div className="flex items-center justify-between px-1">
                <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--nos-muted)]">
                  Workspace
                </span>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={handleNewFile}
                    className="rounded p-1 text-[var(--nos-muted)] hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]"
                    title="New file"
                  >
                    <FilePlus2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPaletteOpen(true);
                      setPaletteQuery('');
                      requestAnimationFrame(() => paletteInputRef.current?.focus({ preventScroll: true }));
                    }}
                    className="rounded p-1 text-[var(--nos-muted)] hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]"
                    title="Fuzzy Finder (Ctrl/Cmd + P)"
                  >
                    <Search className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <select
                aria-label="Starter project"
                value={activeTemplateId}
                onChange={(e) => {
                  const found = ATOM_PROJECT_TEMPLATES.find((t) => t.id === e.target.value);
                  if (found) onSelectTemplate(found);
                }}
                className="nos-input py-1 text-[11px]"
              >
                {ATOM_PROJECT_TEMPLATES.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.name}
                  </option>
                ))}
              </select>

              <div className="flex rounded-lg border border-[var(--nos-border)] bg-[var(--nos-fill)] p-0.5 text-[10.5px]">
                <button
                  type="button"
                  onClick={() => setSidebarTab('project')}
                  className={`flex flex-1 items-center justify-center gap-1 rounded-md py-1 font-medium ${
                    sidebarTab === 'project' ? 'bg-[var(--nos-primary)]/18 text-[var(--nos-primary)]' : 'text-[var(--nos-muted)]'
                  }`}
                >
                  <FolderTree className="h-3 w-3" /> Project
                </button>
                <button
                  type="button"
                  onClick={() => setSidebarTab('vfs')}
                  className={`flex flex-1 items-center justify-center gap-1 rounded-md py-1 font-medium ${
                    sidebarTab === 'vfs' ? 'bg-[var(--nos-primary)]/18 text-[var(--nos-primary)]' : 'text-[var(--nos-muted)]'
                  }`}
                >
                  <FolderOpen className="h-3 w-3" /> home:/
                </button>
              </div>
            </div>

            {/* Tree File List */}
            <div className="min-h-0 flex-1 overflow-y-auto p-1.5 space-y-0.5">
              {sidebarTab === 'project' ? (
                files.map((f) => {
                  const isActive = f.path === activeFile?.path;
                  const fileIssues = allProblems.filter((p) => p.path === f.path && p.severity === 'error').length;
                  return (
                    <div
                      key={f.path}
                      onClick={() => openFileTab(f.path)}
                      className={`group flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-[11.5px] transition-colors ${
                        isActive
                          ? 'bg-[var(--nos-primary)]/16 text-[var(--nos-text)] font-medium'
                          : 'text-[var(--nos-muted)] hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]'
                      }`}
                    >
                      <FileGlyph path={f.path} />
                      <span className="min-w-0 flex-1 truncate">{f.path}</span>
                      {fileIssues > 0 && (
                        <span className="font-mono-tabular text-[10px] text-[var(--nos-text-danger)]">{fileIssues}</span>
                      )}
                      {f.dirty && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--nos-warning)]" />}
                      {files.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteFile(f.path);
                          }}
                          className="hidden shrink-0 rounded p-0.5 opacity-60 hover:opacity-100 group-hover:inline-flex"
                          aria-label={`Delete ${f.path}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  );
                })
              ) : (
                <>
                  <div className="flex items-center justify-between px-1.5 py-1 font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                    <span className="truncate">{vfsDir}</span>
                    {vfsDir !== 'home:/' && (
                      <button
                        type="button"
                        onClick={() => {
                          const parent = vfsDir.replace(/\/[^/]+\/?$/, '') || 'home:/';
                          setVfsDir(parent === 'home:' ? 'home:/' : parent);
                        }}
                        className="hover:text-[var(--nos-text)]"
                      >
                        Up
                      </button>
                    )}
                  </div>
                  {vfsError && <div className="px-2 py-1 text-[10.5px] text-[var(--nos-text-danger)]">{vfsError}</div>}
                  {vfsEntries.map((entry) => (
                    <button
                      key={entry.path}
                      type="button"
                      onClick={() => {
                        if (entry.isDirectory) setVfsDir(entry.path);
                        else void openVfsFile(entry.path);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] text-[var(--nos-muted)] hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]"
                    >
                      {entry.isDirectory ? (
                        <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--nos-primary)]" />
                      ) : (
                        <FileGlyph path={entry.name} />
                      )}
                      <span className="truncate">{entry.name}</span>
                    </button>
                  ))}
                </>
              )}
            </div>
          </aside>
        )}

        {/* Center Editor Column */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Atom Tab Bar */}
          <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--nos-border)] bg-[var(--nos-fill)] px-2 py-1 select-none">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              className="hidden sm:inline-flex shrink-0 rounded-md p-1.5 text-[var(--nos-muted)] hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]"
              title="Toggle Tree View"
            >
              {sidebarOpen ? <PanelLeftClose className="h-3.5 w-3.5" /> : <PanelLeftOpen className="h-3.5 w-3.5" />}
            </button>

            <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
              {openPaths.map((p) => {
                const f = files.find((item) => item.path === p);
                if (!f) return null;
                const isActive = p === activeFile?.path;
                return (
                  <div
                    key={p}
                    onClick={() => setActivePath(p)}
                    className={`flex shrink-0 cursor-pointer items-center gap-1.5 rounded-t-lg border-b-2 px-2.5 py-1.5 whitespace-nowrap transition-colors ${
                      isActive
                        ? 'border-[var(--nos-primary)] bg-[var(--nos-code-bg)] text-[var(--nos-text)] font-medium'
                        : 'border-transparent text-[var(--nos-muted)] hover:bg-[var(--nos-fill-hover)]'
                    }`}
                  >
                    <FileGlyph path={p} />
                    <span>{p}</span>
                    {f.dirty && <span className="h-1.5 w-1.5 rounded-full bg-[var(--nos-warning)]" />}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTab(p);
                      }}
                      className="ml-0.5 opacity-60 hover:opacity-100"
                      aria-label={`Close ${p}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Right pane mode controls */}
            <div className="flex shrink-0 items-center gap-1 pl-2">
              <button
                type="button"
                onClick={() => void saveActiveFile()}
                className="nos-btn py-1 px-2 text-[11px]"
                title="Save active file (Ctrl/Cmd + S)"
              >
                <Save className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => setRightPane((m) => (m === 'split' ? 'preview' : 'split'))}
                className={`nos-btn hidden lg:inline-flex py-1 px-2 text-[11px] ${rightPane === 'split' ? 'nos-btn-primary' : ''}`}
                title="Toggle Side-by-Side Split Code Pane"
              >
                <Columns2 className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => setRightPane((m) => (m === 'preview' ? 'none' : 'preview'))}
                className={`nos-btn py-1 px-2 text-[11px] ${rightPane === 'preview' ? 'nos-btn-primary' : ''}`}
                title="Toggle Live Sandbox Preview"
              >
                <Play className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => setBottomOpen((v) => !v)}
                className="nos-btn py-1 px-2 text-[11px]"
                title="Toggle Bottom Dock"
              >
                {bottomOpen ? <PanelBottomClose className="h-3 w-3" /> : <PanelBottomOpen className="h-3 w-3" />}
              </button>
            </div>
          </div>

          {/* Active Editor (+ Optional Split Code Pane + Live Preview) */}
          <div className="flex min-h-0 flex-1 overflow-hidden">
            {activeFile && (
              <CodeEditorSurface
                value={activeFile.content}
                onChange={(next) => updateFileContent(activeFile.path, next)}
                language={activeLang}
                fontSize={fontSize}
                wordWrap={false}
                lineNumbers={true}
                onCursorChange={setCursor}
                onSaveShortcut={() => void saveActiveFile()}
                jumpRequest={jumpRequest}
                problemLines={activeProblemLines}
                ariaLabel={`Editing ${activeFile.path}`}
                placeholder={`Write ${getLanguageLabel(activeLang)}…`}
              />
            )}

            {rightPane === 'split' && splitFile && (
              <div className="hidden lg:flex w-[48%] shrink-0 flex-col border-l border-[var(--nos-border)]">
                <div className="flex items-center justify-between border-b border-[var(--nos-border)] bg-[var(--nos-fill)] px-2.5 py-1">
                  <select
                    aria-label="Secondary split file"
                    value={splitFile.path}
                    onChange={(e) => setSplitPath(e.target.value)}
                    className="rounded border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-2 py-0.5 text-[11px] text-[var(--nos-text)] outline-none"
                  >
                    {files.map((f) => (
                      <option key={f.path} value={f.path}>
                        {f.path}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setRightPane('preview')}
                    className="rounded p-1 text-[var(--nos-muted)] hover:text-[var(--nos-text)]"
                    aria-label="Close split pane"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
                <CodeEditorSurface
                  value={splitFile.content}
                  onChange={(next) => updateFileContent(splitFile.path, next)}
                  language={splitLang}
                  fontSize={fontSize}
                  wordWrap={false}
                  lineNumbers={true}
                  onSaveShortcut={() => void saveActiveFile()}
                  ariaLabel={`Editing split ${splitFile.path}`}
                />
              </div>
            )}

            {rightPane === 'preview' && (
              <div className="hidden md:flex w-[44%] shrink-0 flex-col border-l border-[var(--nos-border)]">
                <div className="flex items-center justify-between border-b border-[var(--nos-border)] bg-[var(--nos-fill)] px-3 py-1.5">
                  <span className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--nos-text)]">
                    <Sparkles className="h-3.5 w-3.5 text-[var(--nos-primary)]" />
                    Live Sandbox ({scheme})
                  </span>
                  <button type="button" onClick={onRunPreview} className="nos-btn px-2 py-0.5 text-[10.5px]">
                    <RefreshCw className="h-3 w-3" />
                    Run
                  </button>
                </div>
                <iframe
                  key={previewKey}
                  ref={iframeRef}
                  title="Dev Studio Live Preview"
                  srcDoc={previewSrcDoc}
                  sandbox="allow-scripts allow-forms allow-modals"
                  className="min-h-0 flex-1 w-full border-0 bg-white"
                />
              </div>
            )}
          </div>

          {/* Collapsible Bottom Dock: Console | Problems | Terminal */}
          {bottomOpen && (
            <div className="flex h-36 shrink-0 flex-col border-t border-[var(--nos-border)] bg-[var(--nos-code-bg)]/55">
              <div className="flex items-center justify-between border-b border-[var(--nos-border)] bg-[var(--nos-fill)] px-2.5 py-1 select-none">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setBottomTab('console')}
                    className={`rounded-md px-2 py-0.5 text-[10.5px] font-medium ${
                      bottomTab === 'console' ? 'bg-[var(--nos-primary)]/18 text-[var(--nos-primary)]' : 'text-[var(--nos-muted)]'
                    }`}
                  >
                    RPC Console ({logs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setBottomTab('problems')}
                    className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-medium ${
                      bottomTab === 'problems' ? 'bg-[var(--nos-primary)]/18 text-[var(--nos-primary)]' : 'text-[var(--nos-muted)]'
                    }`}
                  >
                    <span>Problems ({allProblems.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBottomTab('search')}
                    className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-medium whitespace-nowrap ${
                      bottomTab === 'search' ? 'bg-[var(--nos-primary)]/18 text-[var(--nos-primary)]' : 'text-[var(--nos-muted)]'
                    }`}
                  >
                    <Search className="h-3 w-3" /> Search
                  </button>
                  <button
                    type="button"
                    onClick={() => setBottomTab('extensions')}
                    className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-medium whitespace-nowrap ${
                      bottomTab === 'extensions' ? 'bg-[var(--nos-primary)]/18 text-[var(--nos-primary)]' : 'text-[var(--nos-muted)]'
                    }`}
                  >
                    Extensions ({STUDIO_EXTENSION_REGISTRY.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setBottomTab('terminal')}
                    className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-medium whitespace-nowrap ${
                      bottomTab === 'terminal' ? 'bg-[var(--nos-primary)]/18 text-[var(--nos-primary)]' : 'text-[var(--nos-muted)]'
                    }`}
                  >
                    <Terminal className="h-3 w-3" /> Terminal
                  </button>
                </div>
                {bottomTab === 'console' && logs.length > 0 && (
                  <button type="button" onClick={onClearLogs} className="text-[10.5px] text-[var(--nos-muted)] hover:text-[var(--nos-text)]">
                    Clear
                  </button>
                )}
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2 font-mono-tabular text-[10.5px]">
                {bottomTab === 'console' && (
                  logs.length === 0 ? (
                    <div className="text-[var(--nos-muted)]">Interact with the live preview to inspect JSON-RPC 2.0 nOS.* calls.</div>
                  ) : (
                    <div className="space-y-0.5">
                      {logs.slice(0, 20).map((l, idx) => (
                        <div key={idx} className="flex gap-2 truncate">
                          <span
                            className={
                              l.dir === 'err'
                                ? 'text-[var(--nos-text-danger)]'
                                : l.dir === 'out'
                                  ? 'text-[var(--nos-text-success)]'
                                  : 'text-[var(--nos-primary)]'
                            }
                          >
                            [{l.dir}]
                          </span>
                          <span className="font-semibold text-[var(--nos-text)]">{l.method}</span>
                          <span className="truncate text-[var(--nos-muted)]">{l.detail}</span>
                        </div>
                      ))}
                    </div>
                  )
                )}

                {bottomTab === 'problems' && (
                  allProblems.length === 0 ? (
                    <div className="text-[var(--nos-text-success)]">No problems detected across {files.length} workspace files.</div>
                  ) : (
                    <div className="space-y-0.5">
                      {allProblems.map((p, i) => (
                        <button
                          key={`${p.path}-${p.line}-${i}`}
                          type="button"
                          onClick={() => {
                            openFileTab(p.path);
                            setJumpRequest({ line: p.line, nonce: Date.now() + Math.random() });
                          }}
                          className="flex w-full items-center gap-2 rounded px-1.5 py-0.5 text-left hover:bg-[var(--nos-fill-hover)]"
                        >
                          <AlertCircle
                            className={`h-3 w-3 shrink-0 ${
                              p.severity === 'error' ? 'text-[var(--nos-text-danger)]' : 'text-[var(--nos-text-warning)]'
                            }`}
                          />
                          <span className="font-medium text-[var(--nos-text)] shrink-0">
                            {p.path}:{p.line}:{p.column}
                          </span>
                          <span className="truncate text-[var(--nos-muted)]">{p.message}</span>
                        </button>
                      ))}
                    </div>
                  )
                )}

                {bottomTab === 'search' && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search text across all project files…"
                        className="w-full rounded-md border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-2 py-1 text-[10.5px] text-[var(--nos-text)] outline-none focus:border-[var(--nos-primary)]"
                      />
                      <span className="shrink-0 text-[10px] text-[var(--nos-muted)]">
                        {searchHits.length} hit{searchHits.length === 1 ? '' : 's'}
                      </span>
                    </div>
                    {searchQuery.trim() && searchHits.length === 0 ? (
                      <div className="text-[var(--nos-muted)]">No matches found for &ldquo;{searchQuery}&rdquo;.</div>
                    ) : (
                      <div className="space-y-0.5">
                        {searchHits.map((hit, idx) => (
                          <button
                            key={`${hit.path}:${hit.line}:${idx}`}
                            type="button"
                            onClick={() => {
                              openFileTab(hit.path);
                              setJumpRequest({ line: hit.line, nonce: Date.now() });
                            }}
                            className="flex w-full items-center gap-2 rounded px-1.5 py-0.5 text-left hover:bg-[var(--nos-fill-hover)]"
                          >
                            <span className="shrink-0 font-medium text-[var(--nos-primary)]">
                              {hit.path}:{hit.line}
                            </span>
                            <span className="truncate text-[var(--nos-muted)]">{hit.preview}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {bottomTab === 'extensions' && (
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {STUDIO_EXTENSION_REGISTRY.map((ext) => (
                      <div
                        key={ext.id}
                        className="rounded-lg border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-2.5 py-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-sans text-[11px] font-semibold text-[var(--nos-text)]">
                            {ext.name}
                          </span>
                          <span
                            className={`shrink-0 text-[9.5px] font-medium ${
                              ext.status === 'built-in'
                                ? 'text-[var(--nos-text-success)]'
                                : ext.status === 'ready-native'
                                  ? 'text-[var(--nos-text-info)]'
                                  : 'text-[var(--nos-muted)]'
                            }`}
                          >
                            {ext.status}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate font-sans text-[10px] text-[var(--nos-muted)]">
                          {ext.transport} · {ext.languages.join(', ')}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {bottomTab === 'terminal' && (
                  <div className="flex h-full flex-col">
                    <div className="flex-1 space-y-1 overflow-y-auto whitespace-pre-wrap">
                      {termLines.map((tl, idx) => (
                        <div
                          key={idx}
                          className={
                            tl.kind === 'in'
                              ? 'text-[var(--nos-primary)]'
                              : tl.kind === 'err'
                                ? 'text-[var(--nos-text-danger)]'
                                : 'text-[var(--nos-text)]'
                          }
                        >
                          {tl.text}
                        </div>
                      ))}
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const current = termInput;
                        setTermInput('');
                        void runTerminalCommand(current);
                      }}
                      className="mt-1 flex items-center gap-1.5 border-t border-[var(--nos-border)] pt-1"
                    >
                      <span className="text-[var(--nos-primary)]">$</span>
                      <input
                        type="text"
                        value={termInput}
                        onChange={(e) => setTermInput(e.target.value)}
                        placeholder="ls, cat index.html, kernel, help…"
                        className="w-full bg-transparent text-[10.5px] text-[var(--nos-text)] outline-none"
                      />
                    </form>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Atom-Style Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nos-border)] bg-[var(--nos-fill)] px-3 py-1 font-mono-tabular text-[10px] text-[var(--nos-muted)] select-none">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1 text-[var(--nos-text)]">
            <GitBranch className="h-3 w-3 text-[var(--nos-primary)]" />
            main
          </span>
          {dirtyCount > 0 && <span className="text-[var(--nos-text-warning)]">{dirtyCount} modified</span>}
          <button
            type="button"
            onClick={() => {
              setBottomOpen(true);
              setBottomTab('problems');
            }}
            className={`flex items-center gap-1 hover:text-[var(--nos-text)] ${
              errorCount > 0 ? 'text-[var(--nos-text-danger)]' : ''
            }`}
          >
            <AlertCircle className="h-3 w-3" />
            <span>{allProblems.length}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPaletteOpen(true);
              setPaletteQuery('');
              requestAnimationFrame(() => paletteInputRef.current?.focus({ preventScroll: true }));
            }}
            className="hidden sm:inline hover:text-[var(--nos-text)]"
          >
            Ctrl+P Finder
          </button>
        </div>

        <div className="flex items-center gap-3">
          <span>
            Ln {cursor.line}, Col {cursor.col}
            {cursor.selChars > 0 ? ` (${cursor.selChars} sel)` : ''}
          </span>
          <select
            aria-label="Active file language"
            value={activeLang}
            onChange={(e) => {
              if (!activeFile) return;
              setLangOverrides((prev) => ({ ...prev, [activeFile.path]: e.target.value as CodeLanguageId }));
            }}
            className="rounded border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-1.5 py-0.5 text-[10px] text-[var(--nos-text)] outline-none"
          >
            {CODE_LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
          <div className="hidden md:flex items-center gap-1">
            <button type="button" onClick={() => setFontSize((s) => Math.max(10.5, s - 0.5))} className="hover:text-[var(--nos-text)]">
              −
            </button>
            <span>{fontSize}px</span>
            <button type="button" onClick={() => setFontSize((s) => Math.min(18, s + 0.5))} className="hover:text-[var(--nos-text)]">
              +
            </button>
          </div>
          <span className="hidden lg:inline">UTF-8</span>
        </div>
      </div>

      {/* Atom Fuzzy Finder / Command Palette Overlay */}
      {paletteOpen && (
        <div
          className="absolute inset-0 z-40 flex items-start justify-center bg-black/50 pt-12 p-4 backdrop-blur-[2px]"
          onClick={() => setPaletteOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="nos-glass-strong flex max-h-[65%] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[var(--nos-border-strong)]"
          >
            <div className="flex items-center gap-2 border-b border-[var(--nos-border)] px-3 py-2">
              <Search className="h-3.5 w-3.5 text-[var(--nos-muted)]" />
              <input
                ref={paletteInputRef}
                type="text"
                value={paletteQuery}
                onChange={(e) => setPaletteQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && paletteItems.length > 0) {
                    e.preventDefault();
                    paletteItems[0].action();
                    setPaletteOpen(false);
                  } else if (e.key === 'Escape') {
                    setPaletteOpen(false);
                  }
                }}
                placeholder="Jump to file or run Studio command…"
                className="w-full bg-transparent text-xs text-[var(--nos-text)] outline-none"
              />
            </div>
            <div className="overflow-y-auto p-1.5 space-y-0.5">
              {paletteItems.length === 0 ? (
                <div className="py-6 text-center text-[11px] text-[var(--nos-muted)]">No matching files or commands.</div>
              ) : (
                paletteItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      item.action();
                      setPaletteOpen(false);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-[var(--nos-fill-hover)]"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="font-mono-tabular text-[9.5px] uppercase text-[var(--nos-primary)] w-7 shrink-0">
                        {item.kind}
                      </span>
                      <span className="truncate font-medium text-[var(--nos-text)]">{item.label}</span>
                    </div>
                    <span className="shrink-0 text-[10.5px] text-[var(--nos-muted)]">{item.detail}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <OsPromptDialog config={promptConfig} onClose={() => setPromptConfig(null)} />
      <OsConfirmDialog config={confirmConfig} onClose={() => setConfirmConfig(null)} />
    </div>
  );
};
