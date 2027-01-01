import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  ExternalLink,
  File as FileIcon,
  Folder,
  Search,
  X,
} from 'lucide-react';
import { formatBytes } from '../lib/api';
import { APP_MAP, findAppForFile } from '../lib/apps';
import { vfsDownloadToHost, vfsMediaUrl, vfsReadText } from '../lib/vfs';
import {
  findTextMatches,
  offsetToLineNumber,
  splitTextByMatches,
  stepMatchIndex,
} from '../lib/textHighlight';
import type { VfsEntry } from '../types/os';

interface QuickLookModalProps {
  entry: VfsEntry | null;
  hasPrev: boolean;
  hasNext: boolean;
  initialQuery?: string;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  onOpen: (entry: VfsEntry) => void;
  onNotify?: (msg: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

const IMAGE_RE = /\.(png|jpe?g|webp|gif|svg|bmp|avif)$/i;
const VIDEO_RE = /\.(mp4|webm|mov|m4v|ogv)$/i;
const AUDIO_RE = /\.(mp3|wav|ogg|m4a|flac|aac)$/i;
const PDF_RE = /\.pdf$/i;
const TEXT_RE = /\.(txt|md|markdown|json|yaml|yml|toml|ini|conf|log|csv|ts|tsx|js|jsx|mjs|cjs|css|html|xml|sh|py|rs|go|sql|srt|vtt|lrc)$/i;

export const QuickLookModal: React.FC<QuickLookModalProps> = ({
  entry,
  hasPrev,
  hasNext,
  initialQuery = '',
  onPrev,
  onNext,
  onClose,
  onOpen,
  onNotify,
}) => {
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [activeMatch, setActiveMatch] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const preContainerRef = useRef<HTMLDivElement>(null);

  // Sync incoming search query when opening a new file from Files search
  const entryPath = entry?.path;
  useEffect(() => {
    if (entryPath) {
      setSearchQuery(initialQuery || '');
      setActiveMatch(0);
    }
  }, [entryPath, initialQuery]);

  useEffect(() => {
    if (!entry) return;
    let cancelled = false;
    let revoke: string | null = null;
    setMediaUrl(null);
    setTextContent(null);
    setTruncated(false);
    setError(null);

    if (entry.isDirectory) {
      setLoading(false);
      return;
    }

    const name = entry.name;
    const isText = TEXT_RE.test(name) || entry.mime?.startsWith('text/') || entry.mime === 'application/json';
    const isMedia = IMAGE_RE.test(name) || VIDEO_RE.test(name) || AUDIO_RE.test(name) || PDF_RE.test(name);

    if (isText) {
      setLoading(true);
      vfsReadText(entry.path)
        .then((raw) => {
          if (cancelled) return;
          const cap = 131072; // 128 KB preview window
          if (raw.length > cap) {
            setTextContent(raw.slice(0, cap));
            setTruncated(true);
          } else {
            setTextContent(raw);
          }
          setLoading(false);
        })
        .catch((err) => {
          if (cancelled) return;
          setError(err instanceof Error ? err.message : 'Unable to preview text.');
          setLoading(false);
        });
    } else if (isMedia) {
      setLoading(true);
      vfsMediaUrl(entry.path)
        .then((res) => {
          if (cancelled) {
            if (res.revoke) URL.revokeObjectURL(res.url);
            return;
          }
          if (res.revoke) revoke = res.url;
          setMediaUrl(res.url);
          setLoading(false);
        })
        .catch((err) => {
          if (cancelled) return;
          setError(err instanceof Error ? err.message : 'Unable to preview media.');
          setLoading(false);
        });
    } else {
      setLoading(false);
    }

    return () => {
      cancelled = true;
      if (revoke) URL.revokeObjectURL(revoke);
    };
  }, [entry]);

  const matchResult = useMemo(() => {
    if (textContent === null || !searchQuery) {
      return { matches: [], truncated: false };
    }
    return findTextMatches(textContent, searchQuery, { caseSensitive, maxMatches: 1000 });
  }, [textContent, searchQuery, caseSensitive]);

  const segments = useMemo(() => {
    if (textContent === null) return [];
    return splitTextByMatches(textContent, matchResult.matches);
  }, [textContent, matchResult.matches]);

  const totalMatches = matchResult.matches.length;

  useEffect(() => {
    if (totalMatches === 0) setActiveMatch(0);
    else if (activeMatch >= totalMatches) setActiveMatch(0);
  }, [totalMatches, activeMatch]);

  // Smoothly scroll the active highlighted occurrence inside its own container (no outer scrollIntoView traps)
  useEffect(() => {
    const container = preContainerRef.current;
    if (totalMatches === 0 || !container) return;
    const target = container.querySelector<HTMLElement>(
      `[data-ql-match-idx="${activeMatch}"]`
    );
    if (target) {
      const cRect = container.getBoundingClientRect();
      const tRect = target.getBoundingClientRect();
      const nextTop = Math.max(0, container.scrollTop + (tRect.top - cRect.top) - cRect.height / 2 + tRect.height / 2);
      container.scrollTo({ top: nextTop, behavior: 'smooth' });
    }
  }, [activeMatch, totalMatches, searchQuery, caseSensitive, textContent]);

  // Global Ctrl/Cmd+F focuses inline Quick Look search when viewing text
  useEffect(() => {
    if (!entry || textContent === null) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        e.stopPropagation();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [entry, textContent]);

  if (!entry) return null;

  const isImg = !entry.isDirectory && IMAGE_RE.test(entry.name);
  const isVid = !entry.isDirectory && VIDEO_RE.test(entry.name);
  const isAud = !entry.isDirectory && AUDIO_RE.test(entry.name);
  const isPdf = !entry.isDirectory && PDF_RE.test(entry.name);
  const appId = findAppForFile(entry.name);
  const openAppLabel = entry.isDirectory ? 'Open Folder' : `Open in ${APP_MAP[appId]?.name || appId}`;

  const activeLine =
    textContent !== null && totalMatches > 0 && matchResult.matches[activeMatch]
      ? offsetToLineNumber(textContent, matchResult.matches[activeMatch].start)
      : null;

  const jumpPrevMatch = () => setActiveMatch((cur) => stepMatchIndex(cur, -1, totalMatches));
  const jumpNextMatch = () => setActiveMatch((cur) => stepMatchIndex(cur, 1, totalMatches));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Quick Look: ${entry.name}`}
      onClick={onClose}
      className="nos-overlay-scrim fixed inset-0 z-[80] flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ background: 'var(--nos-overlay-bg)', borderColor: 'var(--nos-border-strong)' }}
        className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border shadow-[var(--nos-shadow-focused)] backdrop-blur-2xl"
      >
        {/* Header */}
        <div
          style={{ borderColor: 'var(--nos-border)' }}
          className="flex items-center justify-between gap-2 border-b px-4 py-3 text-xs"
        >
          <div className="flex min-w-0 items-center gap-2">
            {entry.isDirectory ? (
              <Folder className="h-4 w-4 shrink-0 text-[var(--nos-primary)]" />
            ) : (
              <FileIcon className="h-4 w-4 shrink-0 text-[var(--nos-primary)]" />
            )}
            <span className="truncate font-semibold text-[var(--nos-text)]">{entry.name}</span>
            {!entry.isDirectory && (
              <span className="hidden sm:inline shrink-0 font-mono-tabular text-[11px] text-[var(--nos-muted)]">
                · {formatBytes(entry.size)}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {(hasPrev || hasNext) && (
              <>
                <button
                  type="button"
                  disabled={!hasPrev}
                  onClick={onPrev}
                  className="nos-btn p-1.5"
                  title="Previous item (←)"
                  aria-label="Previous item"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!hasNext}
                  onClick={onNext}
                  className="nos-btn p-1.5"
                  title="Next item (→)"
                  aria-label="Next item"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => onOpen(entry)}
              className="nos-btn nos-btn-primary px-2.5 py-1 text-[11px]"
            >
              <ExternalLink className="h-3 w-3" />
              <span className="hidden sm:inline">{openAppLabel}</span>
              <span className="sm:hidden">Open</span>
            </button>
            {!entry.isDirectory && (
              <button
                type="button"
                onClick={() =>
                  vfsDownloadToHost(entry.path).catch((err) =>
                    onNotify?.(err instanceof Error ? err.message : 'Download failed.', 'error')
                  )
                }
                className="nos-btn p-1.5"
                title="Download"
                aria-label="Download file"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="nos-btn p-1.5"
              title="Close (Esc)"
              aria-label="Close Quick Look"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* In-file search bar for text previews */}
        {textContent !== null && (
          <div
            style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
            className="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-xs"
          >
            <div className="relative flex min-w-[180px] flex-1 items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--nos-muted)]" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setActiveMatch(0);
                }}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (totalMatches > 0) {
                      if (e.shiftKey) jumpPrevMatch();
                      else jumpNextMatch();
                    }
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    if (searchQuery) {
                      setSearchQuery('');
                      setActiveMatch(0);
                    } else {
                      onClose();
                    }
                  }
                }}
                placeholder="Find inside file… (Ctrl+F)"
                aria-label="Find inside file"
                style={{
                  background: 'var(--nos-input-bg)',
                  borderColor: 'var(--nos-border)',
                  color: 'var(--nos-text)',
                }}
                className="w-full rounded-lg border py-1.5 pl-8 pr-7 text-xs outline-none focus:border-[var(--nos-primary)]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setActiveMatch(0);
                    searchInputRef.current?.focus();
                  }}
                  className="absolute right-2 rounded p-0.5 text-[var(--nos-muted)] hover:text-[var(--nos-text)]"
                  aria-label="Clear search"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setCaseSensitive((v) => !v);
                setActiveMatch(0);
              }}
              aria-pressed={caseSensitive}
              title="Toggle case-sensitive match"
              style={{
                borderColor: caseSensitive ? 'var(--nos-primary)' : 'var(--nos-border)',
                background: caseSensitive ? 'color-mix(in srgb, var(--nos-primary) 16%, transparent)' : 'var(--nos-input-bg)',
                color: caseSensitive ? 'var(--nos-primary)' : 'var(--nos-muted)',
              }}
              className="rounded-lg border px-2 py-1 font-mono-tabular text-[11px] font-semibold transition"
            >
              Aa
            </button>

            <span className="min-w-[82px] text-center font-mono-tabular text-[11px] text-[var(--nos-muted)]">
              {!searchQuery
                ? 'Type to find'
                : totalMatches === 0
                ? 'No matches'
                : `${activeMatch + 1} / ${totalMatches}${matchResult.truncated ? '+' : ''}`}
              {activeLine !== null ? ` · L${activeLine}` : ''}
            </span>

            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={totalMatches === 0}
                onClick={jumpPrevMatch}
                className="nos-btn p-1 disabled:opacity-40"
                title="Previous match (Shift+Enter)"
                aria-label="Previous match"
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={totalMatches === 0}
                onClick={jumpNextMatch}
                className="nos-btn p-1 disabled:opacity-40"
                title="Next match (Enter)"
                aria-label="Next match"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Body */}
        <div
          style={{ background: 'var(--nos-fill)' }}
          className="flex min-h-[260px] flex-1 items-center justify-center overflow-auto p-4 sm:p-5"
        >
          {loading ? (
            <p className="text-xs text-[var(--nos-muted)]">Loading preview…</p>
          ) : error ? (
            <p className="text-xs text-[var(--nos-text-danger)]">{error}</p>
          ) : isImg && mediaUrl ? (
            <img src={mediaUrl} alt={entry.name} className="max-h-[65vh] max-w-full rounded-xl object-contain shadow-md" />
          ) : isVid && mediaUrl ? (
            <video src={mediaUrl} controls className="max-h-[65vh] max-w-full rounded-xl shadow-md" />
          ) : isAud && mediaUrl ? (
            <div
              style={{ background: 'var(--nos-surface-soft)', borderColor: 'var(--nos-border)' }}
              className="flex w-full max-w-md flex-col items-center gap-4 rounded-2xl border p-6"
            >
              <div className="text-sm font-semibold text-[var(--nos-text)]">{entry.name}</div>
              <audio src={mediaUrl} controls className="w-full" />
            </div>
          ) : isPdf && mediaUrl ? (
            <iframe
              src={mediaUrl}
              title={entry.name}
              style={{ borderColor: 'var(--nos-border)' }}
              className="h-[65vh] w-full rounded-xl border bg-white"
            />
          ) : textContent !== null ? (
            <div
              ref={preContainerRef}
              style={{ background: 'var(--nos-code-bg)', borderColor: 'var(--nos-border)' }}
              className="h-[60vh] w-full overflow-auto rounded-2xl border p-4"
            >
              <pre className="whitespace-pre-wrap break-words font-mono-tabular text-[12px] leading-relaxed text-[var(--nos-text)]">
                {segments.map((seg, i) =>
                  seg.isMatch ? (
                    <mark
                      key={`m-${seg.matchIndex}-${i}`}
                      data-ql-match-idx={seg.matchIndex}
                      className={seg.matchIndex === activeMatch ? 'nos-ql-mark-active' : 'nos-ql-mark'}
                    >
                      {seg.text}
                    </mark>
                  ) : (
                    <React.Fragment key={`t-${i}`}>{seg.text}</React.Fragment>
                  )
                )}
              </pre>
              {truncated && (
                <div
                  style={{ borderColor: 'var(--nos-border)' }}
                  className="mt-3 border-t pt-2 text-[11px] text-[var(--nos-text-warning)]"
                >
                  Preview truncated at 128 KB. Open the file to view and search full contents.
                </div>
              )}
              {matchResult.truncated && (
                <div
                  style={{ borderColor: 'var(--nos-border)' }}
                  className="mt-2 pt-1 text-[11px] text-[var(--nos-muted)]"
                >
                  Showing the first 1,000 highlighted occurrences. Narrow your query for exact jumps.
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 text-center text-xs text-[var(--nos-muted)]">
              {entry.isDirectory ? (
                <Folder className="h-14 w-14 text-[var(--nos-primary)]/80" />
              ) : (
                <FileIcon className="h-14 w-14 text-[var(--nos-muted)]/60" />
              )}
              <div className="text-sm font-semibold text-[var(--nos-text)]">{entry.name}</div>
              <div className="font-mono-tabular text-[11px]">{entry.path}</div>
              <div
                style={{ background: 'var(--nos-surface-soft)', borderColor: 'var(--nos-border)' }}
                className="mt-1 grid grid-cols-2 gap-x-6 gap-y-1 rounded-xl border px-4 py-2.5 text-left text-[11px]"
              >
                <span className="text-[var(--nos-muted)]">Type</span>
                <span className="text-[var(--nos-text)]">{entry.isDirectory ? 'Folder' : entry.mime || 'Binary file'}</span>
                {!entry.isDirectory && (
                  <>
                    <span className="text-[var(--nos-muted)]">Size</span>
                    <span className="font-mono-tabular text-[var(--nos-text)]">{formatBytes(entry.size)}</span>
                  </>
                )}
                <span className="text-[var(--nos-muted)]">Modified</span>
                <span className="font-mono-tabular text-[var(--nos-text)]">{new Date(entry.mtime).toLocaleString()}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default QuickLookModal;
