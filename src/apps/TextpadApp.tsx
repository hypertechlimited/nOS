import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bold,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Code2,
  Columns2,
  Copy,
  File as FileIcon,
  FileCode2,
  FilePlus2,
  FileText,
  FolderOpen,
  Hash,
  Heading1,
  Heading2,
  Italic,
  Link2,
  List,
  ListTree,
  Minus,
  Plus,
  Printer,
  Quote,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  Sparkles,
  Square,
  Table2,
  Upload,
  WrapText,
  X,
} from 'lucide-react';
import {
  CodeEditorSurface,
  type EditorCursorState,
  type EditorMatchRange,
} from '../components/editor/CodeEditorSurface';
import { OsConfirmDialog, OsPromptDialog, type OsConfirmConfig, type OsPromptConfig } from '../components/OsDialog';
import { adToBs, formatBsDate } from '../lib/bsDate';
import {
  checkLightweightProblems,
  CODE_LANGUAGE_OPTIONS,
  detectLanguageFromPath,
  extractCodeOutline,
  getLanguageLabel,
  type CodeLanguageId,
} from '../lib/codeHighlighter';
import { validateEntryName, vfsReadText, vfsSearch, vfsWriteText } from '../lib/vfs';
import { scanContentForThreats } from '../lib/securityScanner';
import { clipboardService } from '../services/clipboardService';
import type { AppRuntimeProps, VfsEntry } from '../types/os';

type EditorMode = 'normal' | 'code' | 'split';

interface TabDoc {
  id: string;
  path: string;
  name: string;
  content: string;
  dirty: boolean;
  lastSavedDraftAt?: number;
  languageOverride?: CodeLanguageId;
}

interface StoredDraft {
  content: string;
  updatedAt: number;
  words: number;
}

const MAX_DRAFT_CHARS = 120_000;

function draftKey(userId: string, filePath: string): string {
  return `nos-textpad-draft:${userId}:${filePath}`;
}

function readDraft(userId: string, filePath: string): StoredDraft | null {
  try {
    const raw = localStorage.getItem(draftKey(userId, filePath));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredDraft;
    if (typeof parsed.content !== 'string' || typeof parsed.updatedAt !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeDraft(userId: string, filePath: string, content: string): number | undefined {
  if (content.length > MAX_DRAFT_CHARS) return undefined;
  try {
    const updatedAt = Date.now();
    const words = content.trim() ? content.trim().split(/\s+/).length : 0;
    const payload: StoredDraft = { content, updatedAt, words };
    localStorage.setItem(draftKey(userId, filePath), JSON.stringify(payload));
    return updatedAt;
  } catch {
    return undefined;
  }
}

function clearDraft(userId: string, filePath: string): void {
  try {
    localStorage.removeItem(draftKey(userId, filePath));
  } catch {
    // ignore
  }
}

function computeMatches(text: string, query: string, caseSensitive: boolean): EditorMatchRange[] {
  if (!query) return [];
  const haystack = caseSensitive ? text : text.toLowerCase();
  const needle = caseSensitive ? query : query.toLowerCase();
  const ranges: EditorMatchRange[] = [];
  let idx = 0;
  const maxMatches = 1500;
  while (idx <= haystack.length - needle.length && ranges.length < maxMatches) {
    const found = haystack.indexOf(needle, idx);
    if (found === -1) break;
    ranges.push({ start: found, end: found + needle.length });
    idx = found + Math.max(1, needle.length);
  }
  return ranges;
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

/**
 * Safe inline/block React Markdown renderer (zero innerHTML / XSS exposure).
 * Supports headings, checklists (clickable), tables, quotes, code fences, bold, italic, and safe https links.
 */
function renderMarkdownBlocks(
  markdown: string,
  onToggleCheckbox?: (lineIndex: number) => void
): React.ReactNode {
  const lines = markdown.split('\n');
  const blocks: React.ReactNode[] = [];
  let codeLines: string[] | null = null;

  const renderInline = (text: string, keyPrefix: string): React.ReactNode[] => {
    const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g);
    return tokens.map((tok, i) => {
      if (tok.startsWith('`') && tok.endsWith('`') && tok.length >= 2) {
        return (
          <code
            key={`${keyPrefix}-${i}`}
            className="rounded bg-[var(--nos-fill-hover)] px-1 py-0.5 font-mono-tabular text-[11px] text-[var(--nos-primary)]"
          >
            {tok.slice(1, -1)}
          </code>
        );
      }
      if (tok.startsWith('**') && tok.endsWith('**') && tok.length >= 4) {
        return (
          <strong key={`${keyPrefix}-${i}`} className="font-semibold text-[var(--nos-text)]">
            {tok.slice(2, -2)}
          </strong>
        );
      }
      if (tok.startsWith('*') && tok.endsWith('*') && tok.length >= 3) {
        return (
          <em key={`${keyPrefix}-${i}`} className="italic text-[var(--nos-text)]">
            {tok.slice(1, -1)}
          </em>
        );
      }
      const linkMatch = tok.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
      if (linkMatch) {
        return (
          <a
            key={`${keyPrefix}-${i}`}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[var(--nos-primary)] underline underline-offset-2 hover:opacity-80"
          >
            {linkMatch[1]}
          </a>
        );
      }
      return <React.Fragment key={`${keyPrefix}-${i}`}>{tok}</React.Fragment>;
    });
  };

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];
    if (line.trim().startsWith('```')) {
      if (codeLines === null) {
        codeLines = [];
      } else {
        blocks.push(
          <pre
            key={`code-${idx}`}
            className="my-2 overflow-x-auto rounded-xl border border-[var(--nos-border)] bg-[var(--nos-code-bg)] p-3 font-mono-tabular text-[11px] leading-relaxed text-[var(--nos-text)]"
          >
            {codeLines.join('\n')}
          </pre>
        );
        codeLines = null;
      }
      continue;
    }

    if (codeLines !== null) {
      codeLines.push(line);
      continue;
    }

    if (
      line.trim().startsWith('|') &&
      idx + 1 < lines.length &&
      /^\s*\|?(\s*:?-{2,}:?\s*\|)+\s*$/.test(lines[idx + 1])
    ) {
      const headers = parseTableRow(line);
      const rows: string[][] = [];
      idx += 2;
      while (idx < lines.length && lines[idx].trim().startsWith('|')) {
        rows.push(parseTableRow(lines[idx]));
        idx += 1;
      }
      idx -= 1;
      blocks.push(
        <div key={`tbl-${idx}`} className="my-2 overflow-x-auto rounded-xl border border-[var(--nos-border)]">
          <table className="w-full border-collapse text-left text-[11px]">
            <thead className="bg-[var(--nos-fill)]">
              <tr>
                {headers.map((h, ci) => (
                  <th key={ci} className="border-b border-[var(--nos-border)] px-2.5 py-1.5 font-semibold">
                    {renderInline(h, `th-${idx}-${ci}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri} className="border-b border-[var(--nos-border)] last:border-b-0">
                  {headers.map((_, ci) => (
                    <td key={ci} className="px-2.5 py-1.5 text-[var(--nos-text)]">
                      {renderInline(row[ci] ?? '', `td-${idx}-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    if (line.startsWith('### ')) {
      blocks.push(
        <h3 key={idx} className="mt-3 mb-1 text-sm font-semibold text-[var(--nos-text)]">
          {renderInline(line.slice(4), `h3-${idx}`)}
        </h3>
      );
    } else if (line.startsWith('## ')) {
      blocks.push(
        <h2 key={idx} className="mt-4 mb-1.5 border-b border-[var(--nos-border)] pb-1 text-base font-semibold text-[var(--nos-text)]">
          {renderInline(line.slice(3), `h2-${idx}`)}
        </h2>
      );
    } else if (line.startsWith('# ')) {
      blocks.push(
        <h1 key={idx} className="mt-2 mb-2 text-lg font-bold text-[var(--nos-text)]">
          {renderInline(line.slice(2), `h1-${idx}`)}
        </h1>
      );
    } else if (line.startsWith('> ')) {
      blocks.push(
        <blockquote key={idx} className="my-1 border-l-2 border-[var(--nos-primary)] pl-3 text-xs italic text-[var(--nos-muted)]">
          {renderInline(line.slice(2), `bq-${idx}`)}
        </blockquote>
      );
    } else if (/^- \[( |x|X)\] /.test(line)) {
      const checked = line[3].toLowerCase() === 'x';
      blocks.push(
        <button
          key={idx}
          type="button"
          onClick={() => onToggleCheckbox?.(idx)}
          className="flex w-full items-center gap-2 rounded-lg py-0.5 pl-2 text-left text-xs leading-relaxed text-[var(--nos-text)] hover:bg-[var(--nos-fill-hover)]"
        >
          {checked ? (
            <CheckSquare className="h-3.5 w-3.5 shrink-0 text-[var(--nos-primary)]" />
          ) : (
            <Square className="h-3.5 w-3.5 shrink-0 text-[var(--nos-muted)]" />
          )}
          <span className={checked ? 'line-through opacity-60' : ''}>{renderInline(line.slice(6), `chk-${idx}`)}</span>
        </button>
      );
    } else if (line.startsWith('- ') || line.startsWith('* ')) {
      blocks.push(
        <div key={idx} className="flex gap-2 pl-2 text-xs leading-relaxed text-[var(--nos-text)]">
          <span className="text-[var(--nos-primary)]">•</span>
          <span>{renderInline(line.slice(2), `li-${idx}`)}</span>
        </div>
      );
    } else if (line.trim() === '') {
      blocks.push(<div key={idx} className="h-2.5" />);
    } else {
      blocks.push(
        <p key={idx} className="text-xs leading-relaxed text-[var(--nos-text)]">
          {renderInline(line, `p-${idx}`)}
        </p>
      );
    }
  }

  if (codeLines !== null) {
    blocks.push(
      <pre
        key="code-tail"
        className="my-2 overflow-x-auto rounded-xl border border-[var(--nos-border)] bg-[var(--nos-code-bg)] p-3 font-mono-tabular text-[11px] text-[var(--nos-text)]"
      >
        {codeLines.join('\n')}
      </pre>
    );
  }
  return blocks;
}

const CODE_MODE_LANGS = new Set<CodeLanguageId>([
  'typescript',
  'javascript',
  'html',
  'css',
  'json',
  'python',
  'bash',
  'rust',
  'wgsl',
  'sql',
]);

function isDevStudioFile(lang: CodeLanguageId): boolean {
  return lang === 'html' || lang === 'css' || lang === 'javascript' || lang === 'typescript' || lang === 'json';
}

export const TextpadApp: React.FC<AppRuntimeProps> = ({
  isFocused,
  args,
  user,
  settings,
  openApp,
  notify,
  playSound,
  recordRecent,
  onTitleChange,
}) => {
  const initialPath = args?.path || 'home:/Documents/Scratchpad.md';
  const initialName = initialPath.split('/').pop() || 'Scratchpad.md';
  const initialLang = detectLanguageFromPath(initialPath);

  const [tabs, setTabs] = useState<TabDoc[]>([
    {
      id: 'initial',
      path: initialPath,
      name: initialName,
      content: '',
      dirty: false,
    },
  ]);
  const [activeId, setActiveId] = useState('initial');
  const [editorMode, setEditorMode] = useState<EditorMode>(() =>
    CODE_MODE_LANGS.has(initialLang) ? 'code' : 'normal'
  );
  const [tabSize, setTabSize] = useState<2 | 4>(2);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [pendingDraft, setPendingDraft] = useState<{ path: string; draft: StoredDraft } | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [wordWrap, setWordWrap] = useState(true);
  const [lineNumbers, setLineNumbers] = useState(true);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [problemsOpen, setProblemsOpen] = useState(false);
  const [cursorState, setCursorState] = useState<EditorCursorState>({ line: 1, col: 1, selChars: 0 });
  const [jumpRequest, setJumpRequest] = useState<{ line: number; nonce: number } | null>(null);
  const [fontSize, setFontSize] = useState(() => settings?.appFontSizes?.editor ?? 13);

  useEffect(() => {
    const target = settings?.appFontSizes?.editor;
    if (typeof target === 'number' && Number.isFinite(target)) {
      setFontSize(target);
    }
  }, [settings?.appFontSizes?.editor]);

  const [openModal, setOpenModal] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerFiles, setPickerFiles] = useState<VfsEntry[]>([]);
  const [promptConfig, setPromptConfig] = useState<OsPromptConfig | null>(null);
  const [confirmConfig, setConfirmConfig] = useState<OsConfirmConfig | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const draftTimerRef = useRef<number | null>(null);
  const loadedKeyRef = useRef<string>('');
  const onTitleChangeRef = useRef(onTitleChange);
  const recordRecentRef = useRef(recordRecent);

  useEffect(() => {
    onTitleChangeRef.current = onTitleChange;
    recordRecentRef.current = recordRecent;
  }, [onTitleChange, recordRecent]);

  const active = tabs.find((t) => t.id === activeId) || tabs[0];
  const activeLang: CodeLanguageId = active.languageOverride ?? detectLanguageFromPath(active.path);
  const isProse = editorMode === 'normal';
  const showSplitPreview = editorMode === 'split';
  const [dismissedThreatKey, setDismissedThreatKey] = useState<Record<string, string>>({});

  const threatScan = useMemo(
    () => scanContentForThreats(active.name, active.content),
    [active.name, active.content]
  );
  const activeThreatSig = threatScan.findings.map((f) => f.ruleId).join(',');
  const showThreatCaution =
    !threatScan.clean && dismissedThreatKey[active.id] !== activeThreatSig;

  const openVfsPathInTab = useCallback(
    async (target: string, record = true) => {
      let diskContent = '';
      try {
        diskContent = await vfsReadText(target);
        if (record) recordRecentRef.current(target, 'textpad');
      } catch {
        diskContent = '';
      }
      const name = target.split('/').pop() || target;
      const detected = detectLanguageFromPath(target);
      const existingDraft = readDraft(user.id, target);

      setTabs((prev) => {
        const existingIdx = prev.findIndex((t) => t.path === target);
        if (existingIdx >= 0) {
          const existing = prev[existingIdx];
          setActiveId(existing.id);
          if (existing.dirty) return prev;
          return prev.map((t, idx) => (idx === existingIdx ? { ...t, content: diskContent, dirty: false } : t));
        }

        const isBlankPlaceholder =
          prev.length === 1 &&
          !prev[0].dirty &&
          prev[0].content === '' &&
          (prev[0].id === 'initial' || prev[0].path.endsWith('/Scratchpad.md') || prev[0].path.endsWith('/Untitled.md'));

        const tabId = isBlankPlaceholder ? prev[0].id : `doc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
        setActiveId(tabId);
        const newTab: TabDoc = {
          id: tabId,
          path: target,
          name,
          content: diskContent,
          dirty: false,
        };
        return isBlankPlaceholder ? [newTab] : [...prev, newTab];
      });

      if (CODE_MODE_LANGS.has(detected)) {
        setEditorMode('code');
      }
      onTitleChangeRef.current?.(`Textpad — ${name}`);
      if (existingDraft && existingDraft.content !== diskContent && existingDraft.content.length > 0) {
        setPendingDraft({ path: target, draft: existingDraft });
      } else {
        setPendingDraft(null);
      }
    },
    [user.id]
  );

  const focusEditor = useCallback(() => {
    requestAnimationFrame(() => {
      textareaRef.current?.focus({ preventScroll: true });
    });
  }, []);

  useEffect(() => {
    if (isFocused && !promptConfig && !confirmConfig && !findOpen && !openModal) {
      focusEditor();
    }
  }, [isFocused, activeId, promptConfig, confirmConfig, findOpen, openModal, focusEditor]);

  useEffect(() => {
    const target = args?.path || 'home:/Documents/Scratchpad.md';
    const loadKey = `${user.id}::${target}`;
    if (loadedKeyRef.current === loadKey) return;
    loadedKeyRef.current = loadKey;
    void openVfsPathInTab(target, Boolean(args?.path));
  }, [args?.path, user.id, openVfsPathInTab]);

  useEffect(() => {
    if (!openModal) return;
    let alive = true;
    const t = window.setTimeout(() => {
      vfsSearch('home:/', pickerQuery.trim(), 50)
        .then((items) => {
          if (alive) {
            setPickerFiles(items.filter((e) => !e.isDirectory));
          }
        })
        .catch(() => {});
    }, 150);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [openModal, pickerQuery]);

  const matches = useMemo(
    () => (findOpen ? computeMatches(active.content, findQuery, caseSensitive) : []),
    [findOpen, active.content, findQuery, caseSensitive]
  );

  const outlineSymbols = useMemo(
    () => extractCodeOutline(active.content, activeLang),
    [active.content, activeLang]
  );

  const problems = useMemo(
    () => checkLightweightProblems(active.content, activeLang),
    [active.content, activeLang]
  );

  const problemLines = useMemo(() => {
    const s = new Set<number>();
    for (const p of problems) {
      if (p.severity === 'error') s.add(p.line);
    }
    return s;
  }, [problems]);

  const clampedMatchIdx = matches.length > 0 ? activeMatchIdx % matches.length : 0;

  const scheduleDraftSave = useCallback(
    (docId: string, docPath: string, nextContent: string) => {
      if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current);
      draftTimerRef.current = window.setTimeout(() => {
        const savedAt = writeDraft(user.id, docPath, nextContent);
        if (savedAt) {
          setTabs((prev) =>
            prev.map((t) => (t.id === docId ? { ...t, lastSavedDraftAt: savedAt } : t))
          );
        }
      }, 650);
    },
    [user.id]
  );

  useEffect(() => {
    return () => {
      if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current);
    };
  }, []);

  const updateContent = useCallback(
    (content: string) => {
      setTabs((prev) => prev.map((t) => (t.id === active.id ? { ...t, content, dirty: true } : t)));
      scheduleDraftSave(active.id, active.path, content);
    },
    [active.id, active.path, scheduleDraftSave]
  );

  const setActiveLanguage = (lang: CodeLanguageId) => {
    setTabs((prev) => prev.map((t) => (t.id === active.id ? { ...t, languageOverride: lang } : t)));
    if (CODE_MODE_LANGS.has(lang) && editorMode === 'normal') {
      setEditorMode('code');
    }
  };

  const jumpToLine = useCallback((lineNumber: number) => {
    setJumpRequest({ line: lineNumber, nonce: Date.now() + Math.random() });
  }, []);

  const jumpMatch = (dir: 1 | -1) => {
    if (matches.length === 0) return;
    const nextIdx = (clampedMatchIdx + dir + matches.length) % matches.length;
    setActiveMatchIdx(nextIdx);
    const m = matches[nextIdx];
    const lineNum = active.content.slice(0, m.start).split('\n').length;
    jumpToLine(lineNum);
  };

  // Prose / Markdown insertion helper
  const insertSnippet = (before: string, after = '', fallback = '') => {
    const ta = textareaRef.current;
    if (!ta) {
      updateContent(active.content + before + fallback + after);
      return;
    }
    const start = ta.selectionStart ?? active.content.length;
    const end = ta.selectionEnd ?? start;
    const selected = active.content.slice(start, end) || fallback;
    const next = active.content.slice(0, start) + before + selected + after + active.content.slice(end);
    updateContent(next);
    requestAnimationFrame(() => {
      const nextStart = start + before.length;
      const nextEnd = nextStart + selected.length;
      ta.focus({ preventScroll: true });
      ta.setSelectionRange(nextStart, nextEnd);
    });
  };

  const toggleMarkdownCheckbox = useCallback(
    (lineIndex: number) => {
      const lines = active.content.split('\n');
      const line = lines[lineIndex];
      if (typeof line !== 'string') return;
      if (line.startsWith('- [ ] ')) {
        lines[lineIndex] = `- [x] ${line.slice(6)}`;
      } else if (/^- \[(x|X)\] /.test(line)) {
        lines[lineIndex] = `- [ ] ${line.slice(6)}`;
      } else {
        return;
      }
      updateContent(lines.join('\n'));
    },
    [active.content, updateContent]
  );

  // Text formatting utilities
  const insertTimestamp = () => {
    const now = new Date();
    const ad = now.toISOString().slice(0, 16).replace('T', ' ');
    const bs = formatBsDate(adToBs(now));
    insertSnippet(`${ad} (${bs})`);
    setToolsOpen(false);
    notify('Inserted AD / BS timestamp.', 'success', 'textpad');
  };

  const formatJsonContent = () => {
    try {
      const parsed = JSON.parse(active.content);
      updateContent(JSON.stringify(parsed, null, tabSize));
      notify('Formatted JSON.', 'success', 'textpad');
    } catch {
      notify('Document is not valid JSON.', 'warning', 'textpad');
    }
    setToolsOpen(false);
  };

  const sortDocumentLines = () => {
    const lines = active.content.split('\n').sort((a, b) => a.localeCompare(b));
    updateContent(lines.join('\n'));
    setToolsOpen(false);
    notify('Sorted lines A–Z.', 'success', 'textpad');
  };

  const dedupeDocumentLines = () => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const l of active.content.split('\n')) {
      if (!seen.has(l)) {
        seen.add(l);
        out.push(l);
      }
    }
    updateContent(out.join('\n'));
    setToolsOpen(false);
    notify('Removed duplicate lines.', 'success', 'textpad');
  };

  const trimTrailingWhitespace = () => {
    const next = active.content
      .split('\n')
      .map((l) => l.replace(/[ \t]+$/, ''))
      .join('\n');
    updateContent(next);
    setToolsOpen(false);
    notify('Trimmed trailing whitespace.', 'success', 'textpad');
  };

  const restoreDraft = () => {
    if (!pendingDraft) return;
    const content = pendingDraft.draft.content;
    setTabs((prev) =>
      prev.map((t) =>
        t.path === pendingDraft.path
          ? { ...t, content, dirty: true, lastSavedDraftAt: pendingDraft.draft.updatedAt }
          : t
      )
    );
    setPendingDraft(null);
    notify('Restored unsaved browser draft.', 'success', 'textpad');
    focusEditor();
  };

  const discardDraft = () => {
    if (!pendingDraft) return;
    clearDraft(user.id, pendingDraft.path);
    setPendingDraft(null);
    notify('Discarded cached draft.', 'info', 'textpad');
  };

  const saveActive = useCallback(async () => {
    try {
      await vfsWriteText(active.path, active.content);
      clearDraft(user.id, active.path);
      recordRecentRef.current(active.path, 'textpad');
      setTabs((prev) =>
        prev.map((t) => (t.id === active.id ? { ...t, dirty: false, lastSavedDraftAt: undefined } : t))
      );
      if (pendingDraft?.path === active.path) setPendingDraft(null);
      playSound('sync');
      notify(`Saved ${active.path}`, 'success', 'textpad');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Save failed.', 'error', 'textpad');
    }
  }, [active.id, active.path, active.content, pendingDraft?.path, user.id, notify, playSound]);

  const openSaveAsModal = () => {
    setPromptConfig({
      title: 'Save Document As',
      description: 'Enter a target VFS path (for example home:/Desktop/notes.md or home:/Projects/app.ts).',
      label: 'Destination Path',
      initialValue: active.path,
      placeholder: 'home:/Documents/note.md',
      confirmLabel: 'Save File',
      validate: (val) => {
        const clean = val.trim();
        if (!clean) return 'Destination path cannot be empty.';
        if (!/^(home|opfs|local):\/.+/.test(clean)) return 'Use home:/, opfs:/, or local:/ followed by a file name.';
        const base = clean.split('/').pop() || '';
        return validateEntryName(base);
      },
      onConfirm: async (clean) => {
        await vfsWriteText(clean, active.content);
        clearDraft(user.id, active.path);
        clearDraft(user.id, clean);
        recordRecentRef.current(clean, 'textpad');
        const name = clean.split('/').pop() || clean;
        setTabs((prev) =>
          prev.map((t) =>
            t.id === active.id
              ? { ...t, path: clean, name, dirty: false, lastSavedDraftAt: undefined, languageOverride: undefined }
              : t
          )
        );
        onTitleChangeRef.current?.(`Textpad — ${name}`);
        playSound('sync');
        notify(`Saved to ${clean}`, 'success', 'textpad');
      },
    });
  };

  const openGoToLine = useCallback(() => {
    const totalLines = active.content.split('\n').length;
    setPromptConfig({
      title: 'Go to Line',
      description: `Enter a line number between 1 and ${totalLines}.`,
      label: 'Line Number',
      initialValue: String(cursorState.line),
      placeholder: '1',
      confirmLabel: 'Jump',
      validate: (val) => {
        const num = Number(val.trim());
        if (!Number.isInteger(num) || num < 1 || num > totalLines) {
          return `Enter a whole number between 1 and ${totalLines}.`;
        }
        return null;
      },
      onConfirm: (val) => {
        jumpToLine(Number(val.trim()));
      },
    });
  }, [active.content, cursorState.line, jumpToLine]);

  const replaceCurrent = () => {
    if (matches.length === 0) return;
    const m = matches[clampedMatchIdx];
    const next = active.content.slice(0, m.start) + replaceQuery + active.content.slice(m.end);
    updateContent(next);
  };

  const replaceAll = () => {
    if (!findQuery || matches.length === 0) return;
    let out = '';
    let cursor = 0;
    for (const m of matches) {
      out += active.content.slice(cursor, m.start) + replaceQuery;
      cursor = m.end;
    }
    out += active.content.slice(cursor);
    updateContent(out);
    notify(`Replaced ${matches.length} occurrence(s).`, 'success', 'textpad');
  };

  const addTab = (codeTemplate = false) => {
    const id = `tab-${Date.now()}`;
    const ext = codeTemplate ? 'ts' : 'md';
    const name = `Untitled-${tabs.length + 1}.${ext}`;
    setTabs((prev) => [...prev, { id, path: `home:/Documents/${name}`, name, content: '', dirty: false }]);
    setActiveId(id);
    setPendingDraft(null);
    if (codeTemplate) setEditorMode('code');
    onTitleChangeRef.current?.(`Textpad — ${name}`);
    focusEditor();
  };

  const performCloseTab = (tab: TabDoc) => {
    clearDraft(user.id, tab.path);
    const next = tabs.filter((t) => t.id !== tab.id);
    if (next.length === 0) {
      const freshId = `empty-${Date.now()}`;
      setTabs([{ id: freshId, path: 'home:/Documents/Untitled.md', name: 'Untitled.md', content: '', dirty: false }]);
      setActiveId(freshId);
      onTitleChangeRef.current?.('Textpad — Untitled.md');
    } else {
      setTabs(next);
      if (activeId === tab.id) {
        setActiveId(next[0].id);
        onTitleChangeRef.current?.(`Textpad — ${next[0].name}`);
      }
    }
  };

  const closeTab = (id: string) => {
    const tab = tabs.find((t) => t.id === id);
    if (!tab) return;
    if (tab.dirty) {
      setConfirmConfig({
        title: 'Discard Unsaved Changes?',
        description: `"${tab.name}" has unsaved edits. Closing this tab will discard the cached draft.`,
        confirmLabel: 'Discard Tab',
        danger: true,
        onConfirm: () => performCloseTab(tab),
      });
      return;
    }
    performCloseTab(tab);
  };

  const handleCopyAll = async () => {
    await clipboardService.copyText(active.content, 'Textpad');
    notify('Copied document to clipboard.', 'success', 'textpad');
  };

  const handlePrint = useCallback(() => {
    window.print();
  }, []);

  const handleDroppedFiles = async (files: FileList) => {
    for (const file of Array.from(files)) {
      if (file.size > 2 * 1024 * 1024) {
        notify(`Skipped ${file.name} (over 2 MB text limit).`, 'warning', 'textpad');
        continue;
      }
      const text = await file.text();
      const id = `drop-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const path = `home:/Documents/${file.name}`;
      setTabs((prev) => [...prev, { id, path, name: file.name, content: text, dirty: true }]);
      setActiveId(id);
      if (CODE_MODE_LANGS.has(detectLanguageFromPath(path))) {
        setEditorMode('code');
      }
      scheduleDraftSave(id, path, text);
      notify(`Loaded "${file.name}" into a new tab.`, 'success', 'textpad');
    }
  };

  const stats = useMemo(() => {
    const text = active.content;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    const lines = text.split('\n').length;
    const readMins = Math.max(1, Math.ceil(words / 200));
    return { words, lines, chars: text.length, readMins };
  }, [active.content]);

  const jsonFormattedPreview = useMemo(() => {
    if (activeLang !== 'json') return null;
    try {
      return { ok: true as const, value: JSON.stringify(JSON.parse(active.content || '{}'), null, 2) };
    } catch (err) {
      return { ok: false as const, error: err instanceof Error ? err.message : 'Invalid JSON' };
    }
  }, [activeLang, active.content]);

  const saveActiveRef = useRef(saveActive);
  saveActiveRef.current = saveActive;
  const handlePrintRef = useRef(handlePrint);
  handlePrintRef.current = handlePrint;
  const openGoToLineRef = useRef(openGoToLine);
  openGoToLineRef.current = openGoToLine;

  useEffect(() => {
    if (!isFocused) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveActiveRef.current();
      } else if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFindOpen(true);
        requestAnimationFrame(() => findInputRef.current?.focus({ preventScroll: true }));
      } else if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        setOpenModal(true);
      } else if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        openGoToLineRef.current();
      } else if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        handlePrintRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFocused]);

  const errorCount = problems.filter((p) => p.severity === 'error').length;

  return (
    <div
      className="relative flex h-full w-full flex-col bg-black/10 text-xs text-[var(--nos-text)] select-text"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          e.stopPropagation();
          setDropActive(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDropActive(false);
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files?.length) {
          e.preventDefault();
          e.stopPropagation();
          setDropActive(false);
          void handleDroppedFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* Tab Strip + Hybrid Mode Switcher */}
      <div className="nos-no-print flex items-center gap-1 overflow-x-auto border-b border-[var(--nos-border)] bg-[var(--nos-fill)] px-2 py-1.5 select-none">
        {tabs.map((t) => (
          <div
            key={t.id}
            onClick={() => {
              setActiveId(t.id);
              onTitleChangeRef.current?.(`Textpad — ${t.name}`);
              const d = readDraft(user.id, t.path);
              setPendingDraft(d && d.content !== t.content ? { path: t.path, draft: d } : null);
            }}
            className={`flex shrink-0 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 whitespace-nowrap transition-colors ${
              t.id === active.id
                ? 'bg-[var(--nos-primary)]/18 text-[var(--nos-text)] font-medium'
                : 'text-[var(--nos-muted)] hover:bg-[var(--nos-fill-hover)]'
            }`}
          >
            <span className="truncate max-w-[130px]">{t.name}</span>
            {t.dirty && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--nos-warning)]" aria-label="Unsaved" />}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                closeTab(t.id);
              }}
              className="opacity-60 hover:opacity-100"
              aria-label={`Close ${t.name}`}
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => addTab(editorMode === 'code')}
          className="shrink-0 rounded-lg p-1.5 hover:bg-[var(--nos-fill-hover)]"
          title="New tab"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>

        {/* Hybrid Mode Segmented Switch */}
        <div
          role="group"
          aria-label="Editor mode"
          className="ml-2 flex shrink-0 items-center rounded-lg border border-[var(--nos-border)] bg-[var(--nos-code-bg)]/60 p-0.5"
        >
          {(
            [
              { id: 'normal', label: 'Normal', icon: FileText },
              { id: 'code', label: 'Code', icon: Code2 },
              { id: 'split', label: 'Split', icon: Columns2 },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setEditorMode(id)}
              className={`flex items-center gap-1 rounded-md px-2 py-1 text-[10.5px] font-medium whitespace-nowrap transition-colors ${
                editorMode === id
                  ? 'bg-[var(--nos-primary)] text-[var(--nos-primary-fg)]'
                  : 'text-[var(--nos-muted)] hover:text-[var(--nos-text)]'
              }`}
              title={`Switch to ${label} mode`}
            >
              <Icon className="h-3 w-3" />
              <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1">
          {isDevStudioFile(activeLang) && (
            <button
              type="button"
              onClick={() => openApp('devstudio', { path: active.path })}
              className="nos-btn hidden md:inline-flex py-1 px-2 text-[11px] whitespace-nowrap"
              title="Open file in Dev Studio"
            >
              <FileCode2 className="h-3.5 w-3.5 text-[var(--nos-primary)]" />
              Dev Studio
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpenModal(true)}
            className="nos-btn py-1 px-2 text-[11px]"
            title="Open file from VFS (Ctrl/Cmd + O)"
          >
            <FolderOpen className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setOutlineOpen((v) => !v)}
            className={`nos-btn hidden sm:inline-flex py-1 px-2 text-[11px] ${outlineOpen ? 'nos-btn-primary' : ''}`}
            title="Toggle Document & Code Outline"
          >
            <ListTree className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setToolsOpen((v) => !v)}
            className={`nos-btn py-1 px-2 text-[11px] ${toolsOpen ? 'nos-btn-primary' : ''}`}
            title="Text & Code Utilities"
          >
            <Sparkles className="h-3.5 w-3.5" />
          </button>
          {editorMode !== 'normal' && (
            <button
              type="button"
              onClick={() => setLineNumbers((v) => !v)}
              className={`nos-btn hidden sm:inline-flex py-1 px-2 text-[11px] ${lineNumbers ? 'nos-btn-primary' : ''}`}
              title="Toggle line numbers"
            >
              <Hash className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setWordWrap((v) => !v)}
            className={`nos-btn hidden sm:inline-flex py-1 px-2 text-[11px] ${wordWrap ? 'nos-btn-primary' : ''}`}
            title="Toggle word wrap"
          >
            <WrapText className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setFindOpen((v) => !v);
              requestAnimationFrame(() => findInputRef.current?.focus({ preventScroll: true }));
            }}
            className={`nos-btn py-1 px-2 text-[11px] ${findOpen ? 'nos-btn-primary' : ''}`}
            title="Find & Replace (Ctrl/Cmd + F)"
          >
            <Search className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={handleCopyAll} className="nos-btn hidden lg:inline-flex py-1 px-2 text-[11px]" title="Copy document">
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={handlePrint} className="nos-btn hidden lg:inline-flex py-1 px-2 text-[11px]" title="Print document (Ctrl/Cmd + P)">
            <Printer className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={openSaveAsModal} className="nos-btn hidden sm:inline-flex py-1 px-2 text-[11px] whitespace-nowrap">
            <FilePlus2 className="h-3.5 w-3.5" /> Save As
          </button>
          <button type="button" onClick={() => void saveActive()} className="nos-btn nos-btn-primary py-1 px-2.5 text-[11px] whitespace-nowrap">
            <Save className="h-3.5 w-3.5" /> Save
          </button>
        </div>
      </div>

      {/* Normal Mode Prose Formatting Ribbon */}
      {isProse && (
        <div className="nos-no-print flex items-center gap-1 overflow-x-auto border-b border-[var(--nos-border)] bg-[var(--nos-code-bg)]/35 px-2.5 py-1 text-[11px] select-none">
          <button type="button" onClick={() => insertSnippet('# ', '', 'Heading')} className="rounded-md p-1.5 hover:bg-[var(--nos-fill-hover)]" title="Heading 1">
            <Heading1 className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => insertSnippet('## ', '', 'Section')} className="rounded-md p-1.5 hover:bg-[var(--nos-fill-hover)]" title="Heading 2">
            <Heading2 className="h-3.5 w-3.5" />
          </button>
          <span className="mx-1 h-4 w-px bg-[var(--nos-border)]" />
          <button type="button" onClick={() => insertSnippet('**', '**', 'bold')} className="rounded-md p-1.5 hover:bg-[var(--nos-fill-hover)]" title="Bold">
            <Bold className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => insertSnippet('*', '*', 'italic')} className="rounded-md p-1.5 hover:bg-[var(--nos-fill-hover)]" title="Italic">
            <Italic className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => insertSnippet('`', '`', 'code')} className="rounded-md p-1.5 hover:bg-[var(--nos-fill-hover)]" title="Inline code">
            <Code2 className="h-3.5 w-3.5" />
          </button>
          <span className="mx-1 h-4 w-px bg-[var(--nos-border)]" />
          <button type="button" onClick={() => insertSnippet('- ', '', 'Item')} className="rounded-md p-1.5 hover:bg-[var(--nos-fill-hover)]" title="Bullet list">
            <List className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => insertSnippet('- [ ] ', '', 'Task')} className="rounded-md p-1.5 hover:bg-[var(--nos-fill-hover)]" title="Checklist item">
            <CheckSquare className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => insertSnippet('> ', '', 'Quote')} className="rounded-md p-1.5 hover:bg-[var(--nos-fill-hover)]" title="Blockquote">
            <Quote className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => insertSnippet('[', '](https://example.com)', 'Link text')} className="rounded-md p-1.5 hover:bg-[var(--nos-fill-hover)]" title="Insert link">
            <Link2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => insertSnippet('\n| Column A | Column B |\n| --- | --- |\n| Value 1 | Value 2 |\n')}
            className="rounded-md p-1.5 hover:bg-[var(--nos-fill-hover)]"
            title="Insert table"
          >
            <Table2 className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Utilities Ribbon */}
      {toolsOpen && (
        <div className="nos-no-print flex flex-wrap items-center gap-1.5 border-b border-[var(--nos-border)] bg-[var(--nos-code-bg)]/55 px-3 py-1.5 text-[11px]">
          <span className="mr-1 font-semibold text-[var(--nos-muted)]">Utilities:</span>
          <button type="button" onClick={insertTimestamp} className="nos-btn py-1 px-2 text-[11px]">
            Insert AD/BS Date
          </button>
          <button type="button" onClick={formatJsonContent} className="nos-btn py-1 px-2 text-[11px]">
            Format JSON
          </button>
          <button type="button" onClick={sortDocumentLines} className="nos-btn py-1 px-2 text-[11px]">
            Sort Lines A–Z
          </button>
          <button type="button" onClick={dedupeDocumentLines} className="nos-btn py-1 px-2 text-[11px]">
            Deduplicate Lines
          </button>
          <button type="button" onClick={trimTrailingWhitespace} className="nos-btn py-1 px-2 text-[11px]">
            Trim Trailing Spaces
          </button>
          <button type="button" onClick={openGoToLine} className="nos-btn py-1 px-2 text-[11px]">
            Go to Line (Ctrl+G)
          </button>
        </div>
      )}

      {/* Security Caution Banner */}
      {showThreatCaution && (
        <div className="nos-no-print flex flex-wrap items-center justify-between gap-2 border-b border-red-500/35 bg-red-500/12 px-3 py-1.5 text-[11px] text-[var(--nos-text)]">
          <span className="flex min-w-0 items-center gap-2">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[var(--nos-text-danger)]" />
            <span className="truncate">
              <strong>Security Caution:</strong> {threatScan.findings[0]?.title}
              {threatScan.findings.length > 1 ? ` (+${threatScan.findings.length - 1} more)` : ''}
            </span>
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => openApp('security', { tab: 'antivirus' })}
              className="nos-btn py-0.5 px-2 text-[10.5px]"
            >
              Inspect in Security
            </button>
            <button
              type="button"
              onClick={() =>
                setDismissedThreatKey((prev) => ({ ...prev, [active.id]: activeThreatSig }))
              }
              className="p-0.5 text-[var(--nos-muted)] hover:text-[var(--nos-text)]"
              aria-label="Dismiss security caution"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Restore Draft Banner */}
      {pendingDraft && (
        <div className="nos-no-print flex flex-wrap items-center justify-between gap-2 border-b border-amber-400/30 bg-amber-500/12 px-3 py-2 text-[11px]">
          <span className="flex items-center gap-2">
            <RotateCcw className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>
              Unsaved draft found from {new Date(pendingDraft.draft.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              <span className="mx-1.5 opacity-50">·</span>
              <span className="font-mono-tabular">{pendingDraft.draft.words} words</span>
            </span>
          </span>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={restoreDraft} className="nos-btn nos-btn-primary py-1 px-2.5 text-[11px]">
              Restore Draft
            </button>
            <button type="button" onClick={discardDraft} className="nos-btn py-1 px-2.5 text-[11px]">
              Discard
            </button>
          </div>
        </div>
      )}

      {/* Find & Replace Toolbar */}
      {findOpen && (
        <div className="nos-no-print flex flex-wrap items-center gap-1.5 border-b border-[var(--nos-border)] bg-[var(--nos-code-bg)]/55 px-3 py-2">
          <div className="flex items-center gap-1">
            <input
              ref={findInputRef}
              type="text"
              value={findQuery}
              onChange={(e) => {
                setFindQuery(e.target.value);
                setActiveMatchIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  jumpMatch(e.shiftKey ? -1 : 1);
                } else if (e.key === 'Escape') {
                  e.stopPropagation();
                  setFindOpen(false);
                  focusEditor();
                }
              }}
              placeholder="Find text..."
              className="nos-input select-text w-36 sm:w-44 py-1 text-xs"
            />
            <button
              type="button"
              onClick={() => setCaseSensitive((v) => !v)}
              className={`nos-btn py-1 px-2 font-mono-tabular text-[11px] ${caseSensitive ? 'nos-btn-primary' : ''}`}
              title="Match case"
            >
              Aa
            </button>
            <span className="font-mono-tabular px-1 text-[11px] text-[var(--nos-muted)] whitespace-nowrap">
              {matches.length > 0 ? `${clampedMatchIdx + 1} / ${matches.length}` : findQuery ? '0 / 0' : ''}
            </span>
            <button type="button" onClick={() => jumpMatch(-1)} disabled={matches.length === 0} className="nos-btn p-1" title="Previous match (Shift+Enter)">
              <ChevronUp className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={() => jumpMatch(1)} disabled={matches.length === 0} className="nos-btn p-1" title="Next match (Enter)">
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={replaceQuery}
              onChange={(e) => setReplaceQuery(e.target.value)}
              placeholder="Replace with..."
              className="nos-input select-text w-32 sm:w-40 py-1 text-xs"
            />
            <button type="button" onClick={replaceCurrent} disabled={matches.length === 0} className="nos-btn py-1 px-2 text-[11px]">
              Replace
            </button>
            <button type="button" onClick={replaceAll} disabled={matches.length === 0} className="nos-btn py-1 px-2 text-[11px]">
              All
            </button>
            <button
              type="button"
              onClick={() => {
                setFindOpen(false);
                focusEditor();
              }}
              className="p-1 text-[var(--nos-muted)] hover:text-[var(--nos-text)]"
              aria-label="Close find bar"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Workspace Surface (+ Outline + Code/Prose Editor + Live Split Preview) */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {outlineOpen && (
          <aside className="nos-no-print hidden sm:flex w-48 shrink-0 flex-col border-r border-[var(--nos-border)] bg-[var(--nos-code-bg)]/35">
            <div className="border-b border-[var(--nos-border)] px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--nos-muted)]">
              Outline ({outlineSymbols.length})
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5 space-y-0.5">
              {outlineSymbols.length === 0 ? (
                <p className="p-2 text-[11px] text-[var(--nos-muted)]">
                  Add Markdown headings or code functions/classes to populate outline.
                </p>
              ) : (
                outlineSymbols.map((sym) => (
                  <button
                    key={`${sym.lineIndex}-${sym.name}`}
                    type="button"
                    onClick={() => jumpToLine(sym.lineIndex + 1)}
                    className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-left text-[11px] hover:bg-[var(--nos-fill-hover)]"
                    style={{ paddingLeft: `${sym.level * 8}px` }}
                  >
                    <span className="font-mono-tabular text-[9px] uppercase text-[var(--nos-primary)]/80">
                      {sym.kind === 'heading' ? 'H' + sym.level : sym.kind === 'function' ? 'fn' : sym.kind === 'class' ? 'cl' : '§'}
                    </span>
                    <span className="truncate">{sym.name || 'Untitled'}</span>
                  </button>
                ))
              )}
            </div>
          </aside>
        )}

        <CodeEditorSurface
          value={active.content}
          onChange={updateContent}
          language={activeLang}
          fontSize={fontSize}
          wordWrap={wordWrap}
          lineNumbers={lineNumbers}
          tabSize={tabSize}
          proseMode={isProse}
          findMatches={matches}
          activeMatchIdx={clampedMatchIdx}
          placeholder={
            isProse
              ? 'Write notes, journal entries, checklists, or Markdown…'
              : `Write ${getLanguageLabel(activeLang)} code… (Ctrl+/ to comment, Ctrl+G to jump)`
          }
          ariaLabel={`Editing ${active.name}`}
          onCursorChange={setCursorState}
          onSaveShortcut={() => void saveActive()}
          jumpRequest={jumpRequest}
          textareaRef={textareaRef}
          problemLines={problemLines}
          className={showSplitPreview ? 'hidden md:flex' : 'flex'}
        />

        {showSplitPreview && (
          <div className="nos-no-print flex w-full md:w-[46%] shrink-0 flex-col border-l border-[var(--nos-border)] bg-[var(--nos-code-bg)]/30">
            <div className="flex items-center justify-between border-b border-[var(--nos-border)] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--nos-muted)]">
              <span>
                {activeLang === 'html'
                  ? 'Sandboxed HTML Preview'
                  : activeLang === 'json'
                    ? 'Formatted JSON View'
                    : 'Live Markdown Preview'}
              </span>
              <span className="font-mono-tabular">{getLanguageLabel(activeLang)}</span>
            </div>
            {activeLang === 'html' ? (
              <iframe
                title={`Preview of ${active.name}`}
                sandbox="allow-scripts"
                srcDoc={active.content}
                className="min-h-0 flex-1 w-full bg-white"
              />
            ) : activeLang === 'json' && jsonFormattedPreview ? (
              <div className="min-h-0 flex-1 overflow-auto p-3 font-mono-tabular text-[11px]">
                {jsonFormattedPreview.ok ? (
                  <pre className="whitespace-pre-wrap text-[var(--nos-text)]">{jsonFormattedPreview.value}</pre>
                ) : (
                  <div className="rounded-xl border border-[var(--nos-danger)]/35 bg-[var(--nos-danger)]/10 p-3 text-[var(--nos-text-danger)]">
                    {jsonFormattedPreview.error}
                  </div>
                )}
              </div>
            ) : (
              <div
                style={{ fontSize: 'var(--nos-reader-font, 14px)' }}
                className="min-h-0 flex-1 overflow-y-auto p-4 select-text"
              >
                {active.content.trim() ? (
                  renderMarkdownBlocks(active.content, toggleMarkdownCheckbox)
                ) : (
                  <p className="text-xs text-[var(--nos-muted)]">
                    Start typing Markdown on the left to preview headings, interactive checklists, tables, and code fences.
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Collapsible Lightweight Problems Drawer */}
      {problemsOpen && (
        <div className="nos-no-print max-h-36 overflow-y-auto border-t border-[var(--nos-border)] bg-[var(--nos-code-bg)]/65 p-2 space-y-1">
          {problems.length === 0 ? (
            <div className="px-2 py-1 text-[11px] text-[var(--nos-text-success)]">No syntax issues detected.</div>
          ) : (
            problems.map((p, idx) => (
              <button
                key={`${p.line}-${p.column}-${idx}`}
                type="button"
                onClick={() => jumpToLine(p.line)}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-[11px] hover:bg-[var(--nos-fill-hover)]"
              >
                <AlertCircle
                  className={`h-3.5 w-3.5 shrink-0 ${
                    p.severity === 'error' ? 'text-[var(--nos-text-danger)]' : 'text-[var(--nos-text-warning)]'
                  }`}
                />
                <span className="font-mono-tabular text-[var(--nos-muted)] shrink-0">
                  Ln {p.line}:{p.column}
                </span>
                <span className="truncate text-[var(--nos-text)]">{p.message}</span>
              </button>
            ))
          )}
        </div>
      )}

      {/* Drag & Drop Text File Overlay */}
      {dropActive && (
        <div className="nos-no-print pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-black/75 backdrop-blur-sm">
          <div className="nos-glass flex flex-col items-center gap-2 rounded-3xl px-8 py-6 text-center">
            <Upload className="h-7 w-7 text-[var(--nos-primary)]" />
            <div className="text-sm font-semibold">Drop text or code file to open in new tab</div>
          </div>
        </div>
      )}

      {/* Open VFS File Modal */}
      {openModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={() => setOpenModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="nos-glass-strong flex max-h-[75vh] w-full max-w-md flex-col overflow-hidden rounded-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--nos-border)] px-4 py-2.5">
              <span className="text-sm font-semibold">Open File from home:/</span>
              <button type="button" onClick={() => setOpenModal(false)} className="nos-btn p-1">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="border-b border-[var(--nos-border)] p-3">
              <input
                type="text"
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                placeholder="Search file name…"
                className="nos-input text-xs"
              />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-2 space-y-1">
              {pickerFiles.length === 0 ? (
                <p className="py-8 text-center text-xs text-[var(--nos-muted)]">No matching files found.</p>
              ) : (
                pickerFiles.map((entry) => (
                  <button
                    key={entry.path}
                    type="button"
                    onClick={() => {
                      setOpenModal(false);
                      void openVfsPathInTab(entry.path, true);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs hover:bg-[var(--nos-fill-hover)]"
                  >
                    <FileIcon className="h-3.5 w-3.5 shrink-0 text-[var(--nos-primary)]" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{entry.name}</div>
                      <div className="truncate font-mono-tabular text-[10px] text-[var(--nos-muted)]">{entry.path}</div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Hybrid Editor Status Bar */}
      <div className="nos-no-print flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nos-border)] bg-[var(--nos-fill)] px-3 py-1 font-mono-tabular text-[10px] text-[var(--nos-muted)] select-none">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="truncate max-w-[180px] sm:max-w-[260px]" title={active.path}>
            {active.path}
          </span>
          <button
            type="button"
            onClick={() => setProblemsOpen((v) => !v)}
            className={`flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-[var(--nos-fill-hover)] ${
              errorCount > 0 ? 'text-[var(--nos-text-danger)]' : problems.length > 0 ? 'text-[var(--nos-text-warning)]' : ''
            }`}
            title="Toggle diagnostics drawer"
          >
            <AlertCircle className="h-3 w-3" />
            <span>{problems.length}</span>
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={openGoToLine}
            className="rounded px-1 py-0.5 hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]"
            title="Go to line (Ctrl/Cmd + G)"
          >
            Ln {cursorState.line}, Col {cursorState.col}
            {cursorState.selChars > 0 ? ` (${cursorState.selChars} sel)` : ''}
          </button>

          <button
            type="button"
            onClick={() => setTabSize((s) => (s === 2 ? 4 : 2))}
            className="hidden sm:inline rounded px-1 py-0.5 hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]"
            title="Switch indentation width"
          >
            Spaces: {tabSize}
          </button>

          <select
            aria-label="Syntax language"
            value={activeLang}
            onChange={(e) => setActiveLanguage(e.target.value as CodeLanguageId)}
            className="rounded border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-1.5 py-0.5 text-[10px] text-[var(--nos-text)] outline-none focus:border-[var(--nos-primary)]"
          >
            {CODE_LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>

          <div className="hidden md:flex items-center gap-1">
            <button
              type="button"
              onClick={() => setFontSize((s) => Math.max(11, s - 1))}
              className="rounded p-0.5 hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]"
              title="Decrease editor font size"
            >
              <Minus className="h-3 w-3" />
            </button>
            <span>{fontSize}px</span>
            <button
              type="button"
              onClick={() => setFontSize((s) => Math.min(20, s + 1))}
              className="rounded p-0.5 hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]"
              title="Increase editor font size"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>

          <span className="hidden lg:inline">
            {active.lastSavedDraftAt
              ? `Draft ${new Date(active.lastSavedDraftAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · `
              : ''}
            {stats.lines} ln · {stats.words}w · ~{stats.readMins}m · UTF-8
          </span>
        </div>
      </div>

      <OsPromptDialog config={promptConfig} onClose={() => setPromptConfig(null)} />
      <OsConfirmDialog config={confirmConfig} onClose={() => setConfirmConfig(null)} />
    </div>
  );
};

export default TextpadApp;
