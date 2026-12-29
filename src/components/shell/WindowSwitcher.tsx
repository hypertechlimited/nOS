import React from 'react';
import { APP_MAP } from '../../lib/apps';
import type { WindowHealthEntry, WindowState, WindowThumbnail } from '../../types/os';
import { AppIconBadge } from '../AppIconBadge';

interface WindowSwitcherProps {
  open: boolean;
  order: string[];
  selectedIndex: number;
  windows: WindowState[];
  thumbnails: Record<string, WindowThumbnail | null>;
  healthMap: Record<string, WindowHealthEntry>;
  onSelectWindow: (winId: string) => void;
  onClose: () => void;
}

export const WindowSwitcher: React.FC<WindowSwitcherProps> = ({
  open,
  order,
  selectedIndex,
  windows,
  thumbnails,
  healthMap,
  onSelectWindow,
  onClose,
}) => {
  if (!open || order.length === 0) return null;

  return (
    <div
      className="nos-no-print fixed inset-0 z-[98] flex items-center justify-center bg-black/50 p-4 backdrop-blur-md"
      role="dialog"
      aria-label="Window Switcher"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="nos-glass-strong flex max-w-[min(94vw,980px)] flex-wrap items-stretch justify-center gap-3 rounded-3xl p-4 shadow-2xl"
      >
        {order.map((winId, idx) => {
          const win = windows.find((w) => w.id === winId);
          if (!win) return null;
          const def = APP_MAP[win.appId];
          const thumb = thumbnails[win.id];
          const selected = idx === selectedIndex;
          const health = healthMap[win.id];
          return (
            <button
              key={win.id}
              type="button"
              onClick={() => onSelectWindow(win.id)}
              className={`flex w-52 flex-col overflow-hidden rounded-2xl border text-left transition-all ${
                selected
                  ? 'scale-[1.02] border-[var(--nos-primary)] bg-[var(--nos-primary)]/14 shadow-lg'
                  : 'border-[var(--nos-border)] bg-white/[0.04] hover:bg-white/[0.09]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] bg-black/30 px-2.5 py-1.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  <AppIconBadge appId={win.appId} size="xs" />
                  <span className="truncate text-[11px] font-semibold text-white">{win.title}</span>
                </div>
                {health?.status === 'crashed' ? (
                  <span className="h-2 w-2 shrink-0 rounded-full bg-red-400" title="Crashed" />
                ) : win.minimized ? (
                  <span className="text-[9px] text-[var(--nos-muted)]">MIN</span>
                ) : null}
              </div>
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#060b14]">
                {thumb?.dataUrl ? (
                  <img
                    src={thumb.dataUrl}
                    alt={`Preview of ${win.title}`}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full flex-col justify-between p-2.5">
                    <div className="font-mono-tabular space-y-1 text-[9px] leading-snug text-slate-300">
                      {thumb?.excerpt?.length ? (
                        thumb.excerpt.slice(0, 4).map((line, i) => (
                          <div key={i} className="truncate">
                            {line}
                          </div>
                        ))
                      ) : (
                        <div className="flex h-full flex-col items-center justify-center gap-1.5 pt-2">
                          <AppIconBadge appId={win.appId} size="md" />
                          <span className="text-[10px] text-slate-400">
                            {win.minimized ? 'Minimized window' : def.category}
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="font-mono-tabular flex items-center justify-between text-[9px] text-slate-400">
                      <span>{win.maximized ? 'Maximized' : `${win.width}×${win.height}`}</span>
                      <span>{def.category}</span>
                    </div>
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
