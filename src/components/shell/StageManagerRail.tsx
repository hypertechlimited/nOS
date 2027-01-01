import React from 'react';
import { Columns2, Layers, Minimize2, X } from 'lucide-react';
import { clampWorkspaceIndex } from '../../lib/windowManager';
import type { WindowState } from '../../types/os';
import { AppIconBadge } from '../AppIconBadge';

interface StageManagerRailProps {
  windows: WindowState[];
  focusedId: string | null;
  activeWorkspace: number;
  onFocusWindow: (id: string) => void;
  onMinimizeWindow: (id: string) => void;
  onCloseWindow: (id: string) => void;
  onTileWindows: () => void;
}

export const StageManagerRail: React.FC<StageManagerRailProps> = ({
  windows,
  focusedId,
  activeWorkspace,
  onFocusWindow,
  onMinimizeWindow,
  onCloseWindow,
  onTileWindows,
}) => {
  const wsWindows = windows
    .filter((w) => clampWorkspaceIndex(w.workspace) === activeWorkspace)
    .sort((a, b) => b.lastFocusedAt - a.lastFocusedAt);

  if (wsWindows.length === 0) return null;

  return (
    <aside
      aria-label="Stage Manager Window Shelf"
      className="nos-stage-rail nos-no-print nos-panel-enter absolute left-2.5 top-1/2 z-[42] flex max-h-[calc(100%-24px)] w-36 -translate-y-1/2 flex-col gap-1.5 overflow-y-auto overscroll-contain rounded-2xl p-2"
    >
      <div className="flex items-center justify-between px-1 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--nos-muted)]">
        <span className="flex items-center gap-1">
          <Layers className="h-3 w-3 text-[var(--nos-primary)]" />
          Stage · W{activeWorkspace}
        </span>
        {wsWindows.filter((w) => !w.minimized).length >= 2 && (
          <button
            type="button"
            onClick={onTileWindows}
            className="rounded p-0.5 text-[var(--nos-muted)] hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]"
            title="Tile active windows"
          >
            <Columns2 className="h-3 w-3" />
          </button>
        )}
      </div>

      <div className="space-y-1.5">
        {wsWindows.map((win) => {
          const isActive = win.id === focusedId && !win.minimized;
          return (
            <div
              key={win.id}
              className={`group relative flex flex-col gap-1 rounded-xl border p-2 transition-all ${
                isActive
                  ? 'border-[var(--nos-primary)]/70 bg-[var(--nos-primary)]/18 shadow-sm'
                  : win.minimized
                    ? 'border-[var(--nos-border)] bg-[var(--nos-fill)] opacity-75 hover:opacity-100'
                    : 'border-[var(--nos-border)] bg-[var(--nos-fill)] hover:border-[var(--nos-border-strong)] hover:bg-[var(--nos-fill-hover)]'
              }`}
            >
              <button
                type="button"
                onClick={() => onFocusWindow(win.id)}
                className="flex items-center gap-2 text-left focus:outline-none"
                title={win.minimized ? `Restore ${win.title}` : `Focus ${win.title}`}
              >
                <AppIconBadge appId={win.appId} size="xs" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[11px] font-semibold leading-tight text-[var(--nos-text)]">
                    {win.title}
                  </div>
                  <div className="text-[9.5px] text-[var(--nos-muted)]">
                    {isActive ? 'Focused' : win.minimized ? 'Minimized' : 'Standby'}
                  </div>
                </div>
              </button>

              <div className="absolute right-1 top-1 hidden items-center gap-0.5 group-hover:flex">
                {!win.minimized && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onMinimizeWindow(win.id);
                    }}
                    className="rounded p-0.5 text-[var(--nos-muted)] hover:bg-[var(--nos-fill-active)] hover:text-[var(--nos-text)]"
                    title="Minimize"
                    aria-label={`Minimize ${win.title}`}
                  >
                    <Minimize2 className="h-2.5 w-2.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseWindow(win.id);
                  }}
                  className="rounded p-0.5 text-[var(--nos-muted)] hover:bg-red-500/25 hover:text-[var(--nos-text-danger)]"
                  title="Close"
                  aria-label={`Close ${win.title}`}
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
};
