import React from 'react';
import {
  Activity,
  CopyPlus,
  ExternalLink,
  Info,
  Pin,
  PinOff,
  X,
  XCircle,
} from 'lucide-react';
import { APP_MAP } from '../../lib/apps';
import type { AppId, UserSettings, WindowLaunchArgs, WindowState } from '../../types/os';
import { AppIconBadge } from '../AppIconBadge';

export interface AppMenuTarget {
  appId: AppId;
  x: number;
  y: number;
}

interface AppContextMenuProps {
  menu: AppMenuTarget | null;
  windows: WindowState[];
  settings: UserSettings;
  anchorBottom?: boolean;
  onClose: () => void;
  onOpenApp: (appId: AppId, args?: WindowLaunchArgs, opts?: { forceNewWindow?: boolean }) => void;
  onTogglePin: (appId: AppId) => void;
  onCloseAllOfApp: (appId: AppId) => void;
  onInspectApp: (appId: AppId) => void;
}

export const AppContextMenu: React.FC<AppContextMenuProps> = ({
  menu,
  windows,
  settings,
  anchorBottom = false,
  onClose,
  onOpenApp,
  onTogglePin,
  onCloseAllOfApp,
  onInspectApp,
}) => {
  if (!menu) return null;
  const def = APP_MAP[menu.appId];
  if (!def) return null;

  const openInstances = windows.filter((w) => w.appId === menu.appId);
  const isPinned = settings.pinnedApps.includes(menu.appId);
  const safeLeft = Math.max(8, Math.min(menu.x, (typeof window !== 'undefined' ? window.innerWidth : 1024) - 216));
  const safeTop = Math.max(46, Math.min(menu.y, (typeof window !== 'undefined' ? window.innerHeight : 768) - 270));

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      style={
        anchorBottom
          ? { left: safeLeft, bottom: 74 }
          : { left: safeLeft, top: safeTop }
      }
      className="nos-glass-strong nos-no-print fixed z-[92] max-h-[calc(100vh-56px)] w-52 overflow-y-auto overscroll-contain rounded-2xl p-1.5 text-xs shadow-2xl"
      role="menu"
      aria-label={`${def.name} Context Menu`}
    >
      <div className="flex items-center gap-2 border-b border-[var(--nos-border)] px-2.5 py-1.5">
        <AppIconBadge appId={menu.appId} size="xs" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[11px] font-semibold">{def.name}</div>
          <div className="text-[10px] text-[var(--nos-muted)]">
            {def.category}
            {openInstances.length > 0 ? ` · ${openInstances.length} open` : ''}
          </div>
        </div>
      </div>

      <div className="mt-1 space-y-0.5">
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenApp(menu.appId);
          }}
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-white/10"
        >
          <ExternalLink className="h-3.5 w-3.5 text-[var(--nos-primary)]" />
          {openInstances.length > 0 ? 'Focus Window' : 'Open App'}
        </button>

        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenApp(menu.appId, undefined, { forceNewWindow: true });
          }}
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-white/10"
        >
          <CopyPlus className="h-3.5 w-3.5 text-[var(--nos-primary)]" />
          Open New Window
        </button>

        <button
          type="button"
          onClick={() => {
            onTogglePin(menu.appId);
            onClose();
          }}
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-white/10"
        >
          {isPinned ? (
            <>
              <PinOff className="h-3.5 w-3.5 text-[var(--nos-muted)]" />
              Unpin from Dock
            </>
          ) : (
            <>
              <Pin className="h-3.5 w-3.5 text-[var(--nos-primary)]" />
              Pin to Dock
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenApp('taskmgr');
          }}
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-white/10"
        >
          <Activity className="h-3.5 w-3.5 text-[var(--nos-muted)]" />
          Inspect in Task Manager
        </button>

        <button
          type="button"
          onClick={() => {
            onClose();
            onInspectApp(menu.appId);
          }}
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-white/10"
        >
          <Info className="h-3.5 w-3.5 text-[var(--nos-muted)]" />
          App Details
        </button>

        {openInstances.length > 0 && (
          <>
            <div className="my-1 h-px bg-[var(--nos-border)]" />
            <button
              type="button"
              onClick={() => {
                onCloseAllOfApp(menu.appId);
                onClose();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-red-400 hover:bg-red-500/15"
            >
              <XCircle className="h-3.5 w-3.5" />
              Close All Windows ({openInstances.length})
            </button>
          </>
        )}
      </div>
    </div>
  );
};

interface AppDetailsModalProps {
  appId: AppId | null;
  windows: WindowState[];
  settings: UserSettings;
  onClose: () => void;
  onOpenApp: (appId: AppId, args?: WindowLaunchArgs, opts?: { forceNewWindow?: boolean }) => void;
  onTogglePin: (appId: AppId) => void;
}

export const AppDetailsModal: React.FC<AppDetailsModalProps> = ({
  appId,
  windows,
  settings,
  onClose,
  onOpenApp,
  onTogglePin,
}) => {
  if (!appId) return null;
  const def = APP_MAP[appId];
  if (!def) return null;
  const openCount = windows.filter((w) => w.appId === appId).length;
  const isPinned = settings.pinnedApps.includes(appId);

  return (
    <div
      className="nos-no-print fixed inset-0 z-[95] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="nos-glass-strong max-h-[86vh] w-full max-w-sm overflow-y-auto overscroll-contain rounded-3xl p-5 text-xs shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <AppIconBadge appId={appId} size="lg" />
            <div>
              <h3 className="text-base font-semibold">{def.name}</h3>
              <p className="text-[11px] text-[var(--nos-muted)]">
                {def.category} · {openCount} active window{openCount === 1 ? '' : 's'}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 hover:bg-white/10" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-[var(--nos-muted)]">{def.description}</p>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <div className="rounded-xl border border-[var(--nos-border)] bg-white/[0.03] px-3 py-2">
            <div className="text-[10px] text-[var(--nos-muted)]">Compact Window</div>
            <div className="font-mono-tabular mt-0.5 font-semibold">
              {def.defaultSize.width} × {def.defaultSize.height}
            </div>
          </div>
          <div className="rounded-xl border border-[var(--nos-border)] bg-white/[0.03] px-3 py-2">
            <div className="text-[10px] text-[var(--nos-muted)]">Dock Status</div>
            <div className="mt-0.5 font-semibold">{isPinned ? 'Pinned' : 'Unpinned'}</div>
          </div>
        </div>

        {def.extensions && def.extensions.length > 0 && (
          <div className="mt-3 rounded-xl border border-[var(--nos-border)] bg-white/[0.03] px-3 py-2">
            <div className="text-[10px] text-[var(--nos-muted)]">Supported File Extensions</div>
            <div className="font-mono-tabular mt-1 text-[11px] text-[var(--nos-text)]">
              {def.extensions.join(' · ')}
            </div>
          </div>
        )}

        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenApp(appId);
            }}
            className="nos-btn nos-btn-primary flex-1 text-xs"
          >
            Open App
          </button>
          <button
            type="button"
            onClick={() => onTogglePin(appId)}
            className="nos-btn text-xs"
          >
            {isPinned ? 'Unpin' : 'Pin to Dock'}
          </button>
        </div>
      </div>
    </div>
  );
};
