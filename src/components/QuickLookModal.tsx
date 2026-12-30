import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  File as FileIcon,
  Folder,
  X,
} from 'lucide-react';
import { formatBytes } from '../lib/api';
import { APP_MAP, findAppForFile } from '../lib/apps';
import { vfsDownloadToHost, vfsMediaUrl, vfsReadText } from '../lib/vfs';
import type { VfsEntry } from '../types/os';

interface QuickLookModalProps {
  entry: VfsEntry | null;
  hasPrev: boolean;
  hasNext: boolean;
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
          const cap = 65536;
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

  if (!entry) return null;

  const isImg = !entry.isDirectory && IMAGE_RE.test(entry.name);
  const isVid = !entry.isDirectory && VIDEO_RE.test(entry.name);
  const isAud = !entry.isDirectory && AUDIO_RE.test(entry.name);
  const isPdf = !entry.isDirectory && PDF_RE.test(entry.name);
  const appId = findAppForFile(entry.name);
  const openAppLabel = entry.isDirectory ? 'Open Folder' : `Open in ${APP_MAP[appId]?.name || appId}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Quick Look: ${entry.name}`}
      onClick={onClose}
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/65 p-4 backdrop-blur-md"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="nos-glass-strong flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-white/15 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--nos-border)] px-4 py-3 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            {entry.isDirectory ? (
              <Folder className="h-4 w-4 shrink-0 text-[var(--nos-primary)]" />
            ) : (
              <FileIcon className="h-4 w-4 shrink-0 text-[var(--nos-primary)]" />
            )}
            <span className="truncate font-semibold text-[var(--nos-text)]">{entry.name}</span>
            {!entry.isDirectory && (
              <span className="hidden sm:inline shrink-0 font-mono-tabular text-[10px] text-[var(--nos-muted)]">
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
            <button type="button" onClick={onClose} className="nos-btn p-1.5" title="Close (Space / Esc)" aria-label="Close Quick Look">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex min-h-[260px] flex-1 items-center justify-center overflow-auto bg-black/25 p-5">
          {loading ? (
            <p className="text-xs text-[var(--nos-muted)]">Loading preview…</p>
          ) : error ? (
            <p className="text-xs text-red-300">{error}</p>
          ) : isImg && mediaUrl ? (
            <img src={mediaUrl} alt={entry.name} className="max-h-[65vh] max-w-full rounded-xl object-contain shadow-lg" />
          ) : isVid && mediaUrl ? (
            <video src={mediaUrl} controls className="max-h-[65vh] max-w-full rounded-xl shadow-lg" />
          ) : isAud && mediaUrl ? (
            <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-2xl border border-white/10 bg-white/[0.04] p-6">
              <div className="text-sm font-semibold">{entry.name}</div>
              <audio src={mediaUrl} controls className="w-full" />
            </div>
          ) : isPdf && mediaUrl ? (
            <iframe src={mediaUrl} title={entry.name} className="h-[65vh] w-full rounded-xl border border-white/10 bg-white" />
          ) : textContent !== null ? (
            <div className="h-[60vh] w-full overflow-auto rounded-xl border border-white/10 bg-black/40 p-4">
              <pre className="whitespace-pre-wrap break-words font-mono-tabular text-[11px] leading-relaxed text-[var(--nos-text)]">
                {textContent}
              </pre>
              {truncated && (
                <div className="mt-3 border-t border-white/10 pt-2 text-[10px] text-amber-300">
                  Preview truncated at 64 KB. Open the file to view full contents.
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 text-center text-xs text-[var(--nos-muted)]">
              {entry.isDirectory ? (
                <Folder className="h-14 w-14 text-[var(--nos-primary)]/80" />
              ) : (
                <FileIcon className="h-14 w-14 text-white/40" />
              )}
              <div className="text-sm font-semibold text-[var(--nos-text)]">{entry.name}</div>
              <div className="font-mono-tabular text-[11px] opacity-80">{entry.path}</div>
              <div className="mt-1 grid grid-cols-2 gap-x-6 gap-y-1 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2.5 text-left text-[11px]">
                <span className="opacity-60">Type</span>
                <span>{entry.isDirectory ? 'Folder' : entry.mime || 'Binary file'}</span>
                {!entry.isDirectory && (
                  <>
                    <span className="opacity-60">Size</span>
                    <span className="font-mono-tabular">{formatBytes(entry.size)}</span>
                  </>
                )}
                <span className="opacity-60">Modified</span>
                <span className="font-mono-tabular">{new Date(entry.mtime).toLocaleString()}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default QuickLookModal;
