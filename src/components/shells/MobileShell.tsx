import React from 'react';
import { ChevronLeft, Layers } from 'lucide-react';
import type { WindowState } from '../../types/os';

interface MobileShellProps {
  activeWindows: WindowState[];
  focusedId: string | null;
  onFocusWindow: (winId: string) => void;
  onShowHome: () => void;
  children: React.ReactNode;
}

/**
 * Native Mobile Shell (`<=767px`, `compact-mobile` & `mobile` tiers).
 *
 * Enforces edge-to-edge fullscreen active app sheets, >=44px touch targets,
 * and a compact single-line task strip so combined top/bottom chrome stays <=15%.
 */
export const MobileShell: React.FC<MobileShellProps> = ({
  activeWindows,
  focusedId,
  onFocusWindow,
  onShowHome,
  children,
}) => {
  const hasActiveWindow = activeWindows.length > 0;
  const focused = activeWindows.find((w) => w.id === focusedId) || activeWindows[activeWindows.length - 1] || null;

  return (
    <div
      data-shell-form="mobile"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      <div className={hasActiveWindow ? 'absolute inset-x-0 top-0 bottom-[60px]' : 'absolute inset-0'}>
        {children}
      </div>

      {hasActiveWindow && (
        <div
          role="region"
          aria-label="Mobile task bar"
          className="nos-no-print pointer-events-auto absolute bottom-1.5 left-2 right-2 z-[62] flex items-center gap-1 rounded-2xl border border-[var(--nos-border-strong)] bg-[var(--nos-overlay-bg)] p-1 shadow-[inset_0_1px_0_var(--nos-rim-highlight),var(--nos-shadow-soft)] backdrop-blur-md"
        >
          <button
            type="button"
            onClick={onShowHome}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl px-3 text-[11.5px] font-medium text-[var(--nos-text)] transition-colors hover:bg-[var(--nos-fill-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nos-focus-ring)]"
            aria-label="Return to home screen"
          >
            <ChevronLeft className="h-4 w-4" />
            <span className="whitespace-nowrap">Home</span>
          </button>

          <span className="h-5 w-px shrink-0 bg-[var(--nos-border)]" aria-hidden="true" />

          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
            {activeWindows.map((w) => {
              const active = w.id === focused?.id;
              return (
                <button
                  key={w.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onFocusWindow(w.id)}
                  className={`min-h-[44px] max-w-[152px] shrink-0 truncate rounded-xl px-3 text-[11.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nos-focus-ring)] ${
                    active
                      ? 'bg-[var(--nos-primary-container)] text-[var(--nos-on-primary-container)]'
                      : 'text-[var(--nos-muted)] hover:bg-[var(--nos-fill)] hover:text-[var(--nos-text)]'
                  }`}
                >
                  {w.title}
                </button>
              );
            })}
          </div>

          <span
            className="font-mono-tabular hidden shrink-0 items-center gap-1 pr-2 text-[10.5px] text-[var(--nos-muted)] sm:inline-flex"
            aria-label={`${activeWindows.length} active windows`}
          >
            <Layers className="h-3.5 w-3.5" />
            {activeWindows.length}
          </span>
        </div>
      )}
    </div>
  );
};
