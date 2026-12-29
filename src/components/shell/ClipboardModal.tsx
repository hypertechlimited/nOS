import React, { useEffect, useRef, useState } from 'react';
import { Clipboard, Copy, Pin, PinOff, Trash2, X } from 'lucide-react';
import { clipboardService } from '../../services/clipboardService';
import type { ClipboardEntry } from '../../types/os';

interface ClipboardModalProps {
  open: boolean;
  onClose: () => void;
  onCopied: (message: string) => void;
}

export const ClipboardModal: React.FC<ClipboardModalProps> = ({ open, onClose, onCopied }) => {
  const [entries, setEntries] = useState<ClipboardEntry[]>(() => clipboardService.getEntries());
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return clipboardService.subscribe(() => setEntries(clipboardService.getEntries()));
  }, []);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const raf = requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(raf);
  }, [open]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const filtered = entries.filter(
    (e) => !q || e.text.toLowerCase().includes(q) || e.source.toLowerCase().includes(q)
  );

  return (
    <div
      className="nos-no-print fixed inset-0 z-[94] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Clipboard History"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="nos-glass-strong nos-panel-enter flex max-h-[78vh] w-full max-w-md flex-col overflow-hidden rounded-3xl p-4 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[var(--nos-border)] pb-3">
          <div className="flex items-center gap-2">
            <Clipboard className="h-4 w-4 text-[var(--nos-primary)]" />
            <h3 className="text-sm font-semibold">Clipboard History</h3>
            <span className="font-mono-tabular text-[11px] text-[var(--nos-muted)]">
              {entries.length}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {entries.some((e) => !e.pinned) && (
              <button
                type="button"
                onClick={() => clipboardService.clear(true)}
                className="text-[11px] text-[var(--nos-muted)] hover:text-[var(--nos-text)]"
              >
                Clear unpinned
              </button>
            )}
            <button type="button" onClick={onClose} className="rounded-lg p-1 hover:bg-white/10" aria-label="Close">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter clipboard snippets…"
          className="nos-input mt-3 py-1.5 text-xs"
        />

        <div className="mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain pr-0.5">
          {filtered.length === 0 ? (
            <p className="py-10 text-center text-xs text-[var(--nos-muted)]">
              {entries.length === 0
                ? 'Copied items from Textpad, Terminal, Calculator, or Spotlight appear here.'
                : 'No snippets match your filter.'}
            </p>
          ) : (
            filtered.map((item) => (
              <div
                key={item.id}
                className="group rounded-2xl border border-[var(--nos-border)] bg-black/15 p-2.5 text-xs transition-colors hover:border-[var(--nos-border-strong)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await clipboardService.copyText(item.text, item.source);
                      onCopied('Copied snippet to clipboard.');
                      onClose();
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <pre className="line-clamp-3 whitespace-pre-wrap break-all font-mono-tabular text-[11px] leading-relaxed text-[var(--nos-text)]">
                      {item.text}
                    </pre>
                  </button>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => clipboardService.togglePin(item.id)}
                      className={`rounded-lg p-1 ${
                        item.pinned ? 'text-[var(--nos-primary)]' : 'text-[var(--nos-muted)] hover:text-[var(--nos-text)]'
                      }`}
                      title={item.pinned ? 'Unpin' : 'Pin'}
                    >
                      {item.pinned ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await clipboardService.copyText(item.text, item.source);
                        onCopied('Copied snippet to clipboard.');
                      }}
                      className="rounded-lg p-1 text-[var(--nos-muted)] hover:text-[var(--nos-text)]"
                      title="Copy"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => clipboardService.remove(item.id)}
                      className="rounded-lg p-1 text-[var(--nos-muted)] hover:text-red-400"
                      title="Delete"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[10px] text-[var(--nos-muted)]">
                  <span>{item.source}</span>
                  <span className="font-mono-tabular">
                    {new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
