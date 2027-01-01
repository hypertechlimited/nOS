import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Search, X } from 'lucide-react';

export interface ShortcutItem {
  keys: string;
  label: string;
}

export interface ShortcutCategory {
  id: string;
  title: string;
  items: ShortcutItem[];
}

export const SHORTCUT_CATEGORIES: ShortcutCategory[] = [
  {
    id: 'windows',
    title: 'Window Management',
    items: [
      { keys: 'Alt + Left / Right', label: 'Snap active window left / right half' },
      { keys: 'Alt + 1 / 2 / 3 / 4', label: 'Snap active window to quarter corners' },
      { keys: 'Alt + Shift + 1–4', label: 'Switch Virtual Workspace (1 to 4)' },
      { keys: 'Alt + Up', label: 'Maximize / restore active window' },
      { keys: 'Alt + Shift + T', label: 'Tile all visible windows in a grid' },
      { keys: 'Alt + Shift + R', label: 'Reset all window bounds inside workspace' },
      { keys: 'Alt + Shift + N', label: 'Open new window for active app' },
      { keys: 'Alt + W', label: 'Close active window' },
    ],
  },
  {
    id: 'navigation',
    title: 'Navigation & Search',
    items: [
      { keys: 'Ctrl / Cmd + K', label: 'Open Spotlight (Apps, Files, Math, Timer)' },
      { keys: 'Alt + Tab', label: 'Cycle open windows (MRU switcher)' },
      { keys: 'Ctrl / Cmd + /  or  ?', label: 'Open Keyboard Shortcuts cheat sheet' },
      { keys: 'Escape', label: 'Close active overlay, menu, or dialog' },
    ],
  },
  {
    id: 'apps',
    title: 'Productivity & Apps',
    items: [
      { keys: 'Ctrl / Cmd + Shift + V', label: 'Open Clipboard History' },
      { keys: 'Alt + Shift + M', label: 'Open Task Manager & HAL' },
      { keys: 'Ctrl / Cmd + F', label: 'Find & Replace with syntax overlay (Textpad)' },
      { keys: 'Ctrl / Cmd + /', label: 'Toggle line comment (Textpad & Dev Studio)' },
      { keys: 'Ctrl / Cmd + G', label: 'Go to line number (Textpad)' },
      { keys: 'Ctrl / Cmd + S', label: 'Save document or project file' },
      { keys: 'Ctrl / Cmd + P', label: 'Fuzzy Finder (Dev Studio) / Print (Textpad)' },
    ],
  },
  {
    id: 'system',
    title: 'System Tips',
    items: [
      { keys: 'Drag to edge / corner', label: 'Preview and snap window to halves, top, or quarters' },
      { keys: 'Drag maximized titlebar', label: 'Detach window proportionally back to floating mode' },
      { keys: 'Double-click app icon', label: 'Reset active window bounds to center' },
    ],
  },
];

export function filterShortcutCategories(
  categories: ShortcutCategory[],
  rawQuery: string
): ShortcutCategory[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return categories;
  return categories
    .map((cat) => ({
      ...cat,
      items: cat.items.filter(
        (item) =>
          item.keys.toLowerCase().includes(q) ||
          item.label.toLowerCase().includes(q) ||
          cat.title.toLowerCase().includes(q)
      ),
    }))
    .filter((cat) => cat.items.length > 0);
}

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ open, onClose }) => {
  const [query, setQuery] = useState('');
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (open) {
      restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      return () => {
        setQuery('');
        const target = restoreFocusRef.current;
        if (target && typeof target.focus === 'function') {
          window.requestAnimationFrame(() => target.focus());
        }
      };
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  const filtered = useMemo(() => filterShortcutCategories(SHORTCUT_CATEGORIES, query), [query]);

  if (!open) return null;

  return (
    <div
      className="nos-no-print fixed inset-0 z-[95] flex items-center justify-center bg-black/55 p-3 sm:p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard Shortcuts"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="nos-glass-strong nos-panel-enter flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl p-5 text-xs shadow-2xl sm:p-6"
      >
        <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-[var(--nos-primary)]/18 text-[var(--nos-primary)]">
              <Keyboard className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-base font-semibold leading-tight text-[var(--nos-text)]">
                Keyboard Shortcuts
              </h3>
              <p className="text-[11px] text-[var(--nos-muted)]">
                Press <kbd className="font-mono-tabular font-semibold text-[var(--nos-text)]">⌘/</kbd> or{' '}
                <kbd className="font-mono-tabular font-semibold text-[var(--nos-text)]">?</kbd> anytime
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--nos-muted)] transition-colors hover:bg-white/10 hover:text-[var(--nos-text)]"
            aria-label="Close shortcuts"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Search Input */}
        <div className="relative mb-3 shrink-0">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--nos-muted)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter shortcuts by key or action…"
            aria-label="Filter shortcuts"
            className="nos-input w-full py-2 pl-9 pr-8 text-xs"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear filter"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--nos-muted)] hover:text-[var(--nos-text)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain pr-1">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
              <p className="text-[11px] text-[var(--nos-muted)]">No shortcuts match &ldquo;{query}&rdquo;.</p>
              <button
                type="button"
                onClick={() => setQuery('')}
                className="nos-btn px-3 py-1 text-[11px]"
              >
                Reset filter
              </button>
            </div>
          ) : (
            filtered.map((category) => (
              <section key={category.id}>
                <h4 className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--nos-primary)]">
                  {category.title}
                </h4>
                <div className="space-y-1">
                  {category.items.map((item) => (
                    <div
                      key={`${category.id}-${item.keys}`}
                      className="flex items-center justify-between gap-3 rounded-xl border border-transparent px-2 py-1.5 hover:border-[var(--nos-border)] hover:bg-white/[0.04]"
                    >
                      <span className="text-[var(--nos-muted)]">{item.label}</span>
                      <kbd className="font-mono-tabular shrink-0 rounded-md border border-[var(--nos-border)] bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold text-[var(--nos-text)]">
                        {item.keys}
                      </kbd>
                    </div>
                  ))}
                </div>
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
