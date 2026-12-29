import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  File as FileIcon,
  FilePlus2,
  FolderOpen,
  Hash,
  ListTree,
  Minus,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Square,
  Upload,
  WrapText,
  X,
} from 'lucide-react';
import { OsConfirmDialog, OsPromptDialog, type OsConfirmConfig, type OsPromptConfig } from '../components/OsDialog';
import { adToBs, formatBsDate } from '../lib/bsDate';
import { validateEntryName, vfsReadText, vfsSearch, vfsWriteText } from '../lib/vfs';
import { clipboardService } from '../services/clipboardService';
import type { AppRuntimeProps, VfsEntry } from '../types/os';

interface TabDoc {
  id: string;
  path: string;
  name: string;
  content: string;
  dirty: boolean;
  lastSavedDraftAt?: number;
}

interface StoredDraft {
  content: string;
  updatedAt: number;
  words: number;
}

interface OutlineHeading {
  lineIndex: number;
  level: 1 | 2 | 3;
  text: string;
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

interface MatchRange {
  start: number;
  end: number;
}

function computeMatches(text: string, query: string, caseSensitive: boolean): MatchRange[] {
  if (!query) return [];
  const haystack = caseSensitive ? text : text.toLowerCase();
  const needle = caseSensitive ? query : query.toLowerCase();
  const ranges: MatchRange[] = [];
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

function extractOutlineHeadings(content: string): OutlineHeading[] {
  const lines = content.split('\n');
  const out: OutlineHeading[] = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim().startsWith('```')) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (line.startsWith('### ')) {
      out.push({ lineIndex: i, level: 3, text: line.slice(4).trim() });
    } else if (line.startsWith('## ')) {
      out.push({ lineIndex: i, level: 2, text: line.slice(3).trim() });
    } else if (line.startsWith('# ')) {
      out.push({ lineIndex: i, level: 1, text: line.slice(2).trim() });
    }
  }
  return out;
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
            className="rounded bg-white/10 px-1 py-0.5 font-mono-tabular text-[11px] text-[var(--nos-primary)]"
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
            className="my-2 overflow-x-auto rounded-xl border border-[var(--nos-border)] bg-black/25 p-3 font-mono-tabular text-[11px] leading-relaxed text-[var(--nos-text)]"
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

    // Markdown table block detection: header row + separator row |---|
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
            <thead className="bg-white/[0.05]">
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
          className="flex w-full items-center gap-2 rounded-lg py-0.5 pl-2 text-left text-xs leading-relaxed text-[var(--nos-text)] hover:bg-white/6"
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
        className="my-2 overflow-x-auto rounded-xl border border-[var(--nos-border)] bg-black/25 p-3 font-mono-tabular text-[11px] text-[var(--nos-text)]"
      >
        {codeLines.join('\n')}
      </pre>
    );
  }
  return blocks;
}

export const TextpadApp: React.FC<AppRuntimeProps> = ({
  isFocused,
  args,
  user,
  notify,
  playSound,
  recordRecent,
  onTitleChange,
}) => {
  const initialPath = args?.path || 'home:/Documents/Scratchpad.md';
  const initialName = initialPath.split('/').pop() || 'Scratchpad.md';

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
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [pendingDraft, setPendingDraft] = useState<{ path: string; draft: StoredDraft } | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [wordWrap, setWordWrap] = useState(true);
  const [lineNumbers, setLineNumbers] = useState(true);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [fontSize, setFontSize] = useState(13);
  const [openModal, setOpenModal] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerFiles, setPickerFiles] = useState<VfsEntry[]>([]);
  const [promptConfig, setPromptConfig] = useState<OsPromptConfig | null>(null);
  const [confirmConfig, setConfirmConfig] = useState<OsConfirmConfig | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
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

  const outlineHeadings = useMemo(() => extractOutlineHeadings(active.content), [active.content]);

  const clampedMatchIdx = matches.length > 0 ? activeMatchIdx % matches.length : 0;

  const highlightedContent = useMemo(() => {
    if (!findOpen || !findQuery || matches.length === 0) {
      return active.content + (active.content.endsWith('\n') ? ' ' : '');
    }
    const parts: React.ReactNode[] = [];
    let cursor = 0;
    for (let i = 0; i < matches.length; i += 1) {
      const m = matches[i];
      if (m.start > cursor) {
        parts.push(active.content.slice(cursor, m.start));
      }
      parts.push(
        <mark
          key={`${m.start}-${m.end}`}
          className={i === clampedMatchIdx ? 'nos-highlight-active' : 'nos-highlight-mark'}
        >
          {active.content.slice(m.start, m.end)}
        </mark>
      );
      cursor = m.end;
    }
    if (cursor < active.content.length) {
      parts.push(active.content.slice(cursor));
    }
    if (active.content.endsWith('\n')) parts.push(' ');
    return parts;
  }, [findOpen, findQuery, matches, clampedMatchIdx, active.content]);

  const syncScroll = useCallback(() => {
    const ta = textareaRef.current;
    const bd = backdropRef.current;
    if (ta && bd) {
      bd.scrollTop = ta.scrollTop;
      bd.scrollLeft = ta.scrollLeft;
    }
    if (ta && gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
  }, []);

  const jumpToLine = useCallback(
    (lineIdx: number) => {
      const ta = textareaRef.current;
      if (!ta) return;
      const lines = active.content.split('\n');
      let charOffset = 0;
      for (let i = 0; i < lineIdx && i < lines.length; i += 1) {
        charOffset += lines[i].length + 1;
      }
      const lineHeight = fontSize * 1.65;
      ta.scrollTop = Math.max(0, lineIdx * lineHeight - ta.clientHeight * 0.25);
      ta.focus({ preventScroll: true });
      ta.setSelectionRange(charOffset, charOffset + (lines[lineIdx]?.length || 0));
      syncScroll();
    },
    [active.content, fontSize, syncScroll]
  );

  const scrollToMatch = useCallback(
    (index: number) => {
      const ta = textareaRef.current;
      const m = matches[index];
      if (!ta || !m) return;
      const beforeText = active.content.slice(0, m.start);
      const lineIdx = beforeText.split('\n').length - 1;
      const lineHeight = fontSize * 1.65;
      const targetTop = Math.max(0, lineIdx * lineHeight - ta.clientHeight * 0.35);
      ta.scrollTop = targetTop;
      syncScroll();
    },
    [matches, active.content, fontSize, syncScroll]
  );

  const jumpMatch = (dir: 1 | -1) => {
    if (matches.length === 0) return;
    const nextIdx = (clampedMatchIdx + dir + matches.length) % matches.length;
    setActiveMatchIdx(nextIdx);
    scrollToMatch(nextIdx);
  };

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
    const stamp = `${ad} (${bs})`;
    const ta = textareaRef.current;
    if (ta) {
      const s = ta.selectionStart ?? active.content.length;
      const e = ta.selectionEnd ?? s;
      updateContent(active.content.slice(0, s) + stamp + active.content.slice(e));
    } else {
      updateContent(active.content + stamp);
    }
    setToolsOpen(false);
    notify('Inserted AD / BS timestamp.', 'success', 'textpad');
  };

  const formatJsonContent = () => {
    try {
      const parsed = JSON.parse(active.content);
      updateContent(JSON.stringify(parsed, null, 2));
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
      description: 'Enter a target VFS path (for example home:/Desktop/notes.md or home:/Documents/todo.txt).',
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
            t.id === active.id ? { ...t, path: clean, name, dirty: false, lastSavedDraftAt: undefined } : t
          )
        );
        onTitleChangeRef.current?.(`Textpad — ${name}`);
        playSound('sync');
        notify(`Saved to ${clean}`, 'success', 'textpad');
      },
    });
  };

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

  const addTab = () => {
    const id = `tab-${Date.now()}`;
    const name = `Untitled-${tabs.length + 1}.md`;
    setTabs((prev) => [...prev, { id, path: `home:/Documents/${name}`, name, content: '', dirty: false }]);
    setActiveId(id);
    setPendingDraft(null);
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

  const lineCountArray = useMemo(() => Array.from({ length: stats.lines }, (_, i) => i + 1), [stats.lines]);

  const saveActiveRef = useRef(saveActive);
  saveActiveRef.current = saveActive;
  const handlePrintRef = useRef(handlePrint);
  handlePrintRef.current = handlePrint;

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
      } else if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        handlePrintRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFocused]);

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart ?? 0;
      const end = ta.selectionEnd ?? 0;
      const next = active.content.slice(0, start) + '  ' + active.content.slice(end);
      updateContent(next);
      requestAnimationFrame(() => {
        ta.selectionStart = ta.selectionEnd = start + 2;
      });
    }
  };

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
          handleDroppedFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* Tab Strip */}
      <div className="nos-no-print flex items-center gap-1 overflow-x-auto border-b border-[var(--nos-border)] bg-white/[0.03] px-2 py-1.5 select-none">
        {tabs.map((t) => (
          <div
            key={t.id}
            onClick={() => {
              setActiveId(t.id);
              onTitleChangeRef.current?.(`Textpad — ${t.name}`);
              const d = readDraft(user.id, t.path);
              setPendingDraft(d && d.content !== t.content ? { path: t.path, draft: d } : null);
            }}
            className={`flex shrink-0 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 whitespace-nowrap ${
              t.id === active.id
                ? 'bg-[var(--nos-primary)]/20 text-[var(--nos-text)] font-medium'
                : 'text-[var(--nos-muted)] hover:bg-white/8'
            }`}
          >
            <span className="truncate max-w-[130px]">
              {t.name}
              {t.dirty ? ' •' : ''}
            </span>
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
        <button type="button" onClick={addTab} className="shrink-0 rounded-lg p-1.5 hover:bg-white/10" title="New tab">
          <Plus className="h-3.5 w-3.5" />
        </button>

        <div className="ml-auto flex shrink-0 items-center gap-1">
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
            title="Toggle Document Outline"
          >
            <ListTree className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setToolsOpen((v) => !v)}
            className={`nos-btn py-1 px-2 text-[11px] ${toolsOpen ? 'nos-btn-primary' : ''}`}
            title="Text Formatting Utilities"
          >
            <Sparkles className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setPreviewOpen((v) => !v)}
            className={`nos-btn py-1 px-2 text-[11px] ${previewOpen ? 'nos-btn-primary' : ''}`}
            title="Toggle Markdown split preview"
          >
            <Eye className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setLineNumbers((v) => !v)}
            className={`nos-btn hidden sm:inline-flex py-1 px-2 text-[11px] ${lineNumbers ? 'nos-btn-primary' : ''}`}
            title="Toggle line numbers"
          >
            <Hash className="h-3.5 w-3.5" />
          </button>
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
          <button type="button" onClick={handleCopyAll} className="nos-btn hidden sm:inline-flex py-1 px-2 text-[11px]" title="Copy document">
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={handlePrint} className="nos-btn hidden sm:inline-flex py-1 px-2 text-[11px]" title="Print document (Ctrl/Cmd + P)">
            <Printer className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={openSaveAsModal} className="nos-btn hidden sm:inline-flex py-1 px-2 text-[11px]">
            <FilePlus2 className="h-3.5 w-3.5" /> Save As
          </button>
          <button type="button" onClick={() => void saveActive()} className="nos-btn nos-btn-primary py-1 px-2.5 text-[11px]">
            <Save className="h-3.5 w-3.5" /> Save
          </button>
        </div>
      </div>

      {/* Text Tools Ribbon */}
      {toolsOpen && (
        <div className="nos-no-print flex flex-wrap items-center gap-1.5 border-b border-[var(--nos-border)] bg-black/20 px-3 py-1.5 text-[11px]">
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
        <div className="nos-no-print flex flex-wrap items-center gap-1.5 border-b border-[var(--nos-border)] bg-black/20 px-3 py-2">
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

      {/* Editor Surface (+ Outline + Gutter + Split Markdown Preview) */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {outlineOpen && (
          <aside className="nos-no-print hidden sm:flex w-44 shrink-0 flex-col border-r border-[var(--nos-border)] bg-black/15">
            <div className="border-b border-[var(--nos-border)] px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--nos-muted)]">
              Outline ({outlineHeadings.length})
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5 space-y-0.5">
              {outlineHeadings.length === 0 ? (
                <p className="p-2 text-[11px] text-[var(--nos-muted)]">Add # headings to build an outline.</p>
              ) : (
                outlineHeadings.map((h) => (
                  <button
                    key={`${h.lineIndex}-${h.text}`}
                    type="button"
                    onClick={() => jumpToLine(h.lineIndex)}
                    className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-left text-[11px] hover:bg-white/8"
                    style={{ paddingLeft: `${h.level * 8}px` }}
                  >
                    <span className="truncate">{h.text || 'Untitled'}</span>
                  </button>
                ))
              )}
            </div>
          </aside>
        )}

        <div
          className={`relative min-h-0 flex-1 overflow-hidden flex ${previewOpen ? 'hidden md:flex' : 'flex'}`}
          style={{ ['--nos-editor-font-size' as string]: `${fontSize}px` }}
        >
          {lineNumbers && (
            <div
              ref={gutterRef}
              aria-hidden="true"
              className="nos-no-print w-10 shrink-0 overflow-hidden border-r border-[var(--nos-border)] bg-black/15 py-3.5 pr-2 text-right font-mono-tabular text-[var(--nos-muted)] select-none"
              style={{ fontSize: `${fontSize}px`, lineHeight: 1.65 }}
            >
              {lineCountArray.map((n) => (
                <div key={n}>{n}</div>
              ))}
            </div>
          )}

          <div
            className="relative min-h-0 flex-1 overflow-hidden cursor-text"
            onClick={() => {
              if (document.activeElement !== textareaRef.current) {
                focusEditor();
              }
            }}
          >
            <div
              ref={backdropRef}
              aria-hidden="true"
              className={`nos-editor-layer nos-no-print pointer-events-none absolute inset-0 overflow-hidden text-transparent ${
                wordWrap ? '' : 'is-nowrap'
              }`}
            >
              {highlightedContent}
            </div>
            <textarea
              ref={textareaRef}
              value={active.content}
              onChange={(e) => updateContent(e.target.value)}
              onKeyDown={handleEditorKeyDown}
              onScroll={syncScroll}
              wrap={wordWrap ? 'soft' : 'off'}
              placeholder="Start typing notes, code, tables, or Markdown…"
              aria-label={`Editing ${active.name}`}
              className={`nos-editor-layer nos-printable-content relative z-10 h-full w-full resize-none overflow-auto bg-transparent text-[var(--nos-text)] outline-none select-text ${
                wordWrap ? '' : 'is-nowrap'
              }`}
              spellCheck={true}
            />
          </div>
        </div>

        {previewOpen && (
          <div className="nos-no-print w-full md:w-[46%] shrink-0 overflow-y-auto border-l border-[var(--nos-border)] bg-black/15 p-4 select-text">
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

      {/* Drag & Drop Text File Overlay */}
      {dropActive && (
        <div className="nos-no-print pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-black/75 backdrop-blur-sm">
          <div className="nos-glass flex flex-col items-center gap-2 rounded-3xl px-8 py-6 text-center">
            <Upload className="h-7 w-7 text-[var(--nos-primary)]" />
            <div className="text-sm font-semibold">Drop text file to open in new tab</div>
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
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs hover:bg-white/10"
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

      {/* Footer Status */}
      <div className="nos-no-print flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nos-border)] bg-black/15 px-3 py-1.5 font-mono-tabular text-[10px] text-[var(--nos-muted)] select-none">
        <span className="truncate max-w-[44%]">{active.path}</span>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setFontSize((s) => Math.max(11, s - 1))}
              className="rounded p-0.5 hover:bg-white/10 hover:text-[var(--nos-text)]"
              title="Decrease editor font size"
            >
              <Minus className="h-3 w-3" />
            </button>
            <span>{fontSize}px</span>
            <button
              type="button"
              onClick={() => setFontSize((s) => Math.min(20, s + 1))}
              className="rounded p-0.5 hover:bg-white/10 hover:text-[var(--nos-text)]"
              title="Increase editor font size"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>
          <span>
            {active.lastSavedDraftAt
              ? `Draft saved ${new Date(active.lastSavedDraftAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · `
              : ''}
            {stats.lines} ln · {stats.words} words · ~{stats.readMins}m read · {stats.chars} chars
          </span>
        </div>
      </div>

      <OsPromptDialog config={promptConfig} onClose={() => setPromptConfig(null)} />
      <OsConfirmDialog config={confirmConfig} onClose={() => setConfirmConfig(null)} />
    </div>
  );
};

export default TextpadApp;
