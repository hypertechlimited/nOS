import React from 'react';
import { Columns2, Maximize2 } from 'lucide-react';
import type { WindowState } from '../../types/os';

interface TabletShellProps {
  activeWindows: WindowState[];
  focusedId: string | null;
  splitActive: boolean;
  onToggleSplit: () => void;
  onFocusWindow: (winId: string) => void;
  children: React.ReactNode;
}

/**
 * Native Tablet Shell (`768px–1100px`).
 *
 * Adds a touch-friendly split-sidecar affordance whenever >=2 workspace windows
 * are open, pairing primary and companion panes cleanly at 50/50 or 60/40 without
 * dragging tiny desktop window borders.
 */
export const TabletShell: React.FC<TabletShellProps> = ({
  activeWindows,
  focusedId,
  splitActive,
  onToggleSplit,
  onFocusWindow,
  children,
}) => {
  const canSplit = activeWindows.length >= 2;
  const focused = activeWindows.find((w) => w.id === focusedId) || activeWindows[activeWindows.length - 1] || null;
  const companion = focused ? activeWindows.find((w) => w.id !== focused.id) || null : null;

  return (
    <div
      data-shell-form="tablet"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      {children}

      {canSplit && (
        <div
          role="region"
          aria-label="Tablet split controls"
          className="nos-no-print pointer-events-auto absolute bottom-2 right-3 z-[62] flex items-center gap-1 rounded-2xl border border-[var(--nos-border-strong)] bg-[var(--nos-overlay-bg)] p-1 shadow-[inset_0_1px_0_var(--nos-rim-highlight),var(--nos-shadow-soft)] backdrop-blur-md"
        >
          <button
            type="button"
            onClick={onToggleSplit}
            aria-pressed={splitActive}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 text-[11.5px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nos-focus-ring)] ${
              splitActive
                ? 'bg-[var(--nos-primary-container)] text-[var(--nos-on-primary-container)]'
                : 'text-[var(--nos-text)] hover:bg-[var(--nos-fill-hover)]'
            }`}
          >
            {splitActive ? <Maximize2 className="h-3.5 w-3.5" /> : <Columns2 className="h-3.5 w-3.5" />}
            <span>{splitActive ? 'Exit Split' : 'Split Sidecar'}</span>
          </button>

          {companion && (
            <button
              type="button"
              onClick={() => onFocusWindow(companion.id)}
              className="inline-flex min-h-[44px] max-w-[148px] items-center gap-1 truncate rounded-xl px-3 text-[11.5px] text-[var(--nos-muted)] transition-colors hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nos-focus-ring)]"
              title={`Switch to ${companion.title}`}
            >
              <span className="truncate">{companion.title}</span>
              <span className="font-mono-tabular shrink-0 text-[10px] opacity-75">
                · {activeWindows.length}
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
