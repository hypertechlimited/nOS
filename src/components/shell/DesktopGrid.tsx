import React from 'react';
import {
  Edit3,
  FilePlus2,
  Folder,
  FolderPlus,
  LayoutGrid,
  Paintbrush,
  RefreshCw,
  Terminal as TermIcon,
  Trash2,
} from 'lucide-react';
import { APP_REGISTRY, findAppForFile } from '../../lib/apps';
import type { AppId, ThemeId, VfsEntry, WindowLaunchArgs, WrappedPwaPackage } from '../../types/os';
import { AppIconBadge } from '../AppIconBadge';

interface DesktopGridProps {
  isMobile: boolean;
  theme: ThemeId;
  wallpaper: string;
  desktopRows: number;
  desktopEntries: VfsEntry[];
  selectedDesktopPath: string | null;
  desktopMenu: { x: number; y: number; entry?: VfsEntry } | null;
  onSelectPath: (path: string | null) => void;
  onSetMenu: (menu: { x: number; y: number; entry?: VfsEntry } | null) => void;
  onOpenApp: (appId: AppId, args?: WindowLaunchArgs, opts?: { forceNewWindow?: boolean }) => void;
  onAppContextMenu: (appId: AppId, x: number, y: number) => void;
  onOpenEntry: (entry: VfsEntry) => void;
  onRenameEntry: (entry: VfsEntry) => void;
  onDeleteEntry: (entry: VfsEntry) => void;
  onNewFolder: () => void;
  onNewFile: () => void;
  wrappedApps?: WrappedPwaPackage[];
  onRefreshDesktop: () => void;
  onTileWindows: () => void;
  onOpenWidgets?: () => void;
}

export const DesktopGrid: React.FC<DesktopGridProps> = ({
  isMobile,
  theme,
  wallpaper,
  desktopRows,
  desktopEntries,
  selectedDesktopPath,
  desktopMenu,
  onSelectPath,
  onSetMenu,
  onOpenApp,
  onAppContextMenu,
  onOpenEntry,
  onRenameEntry,
  onDeleteEntry,
  onNewFolder,
  onNewFile,
  wrappedApps = [],
  onRefreshDesktop,
  onTileWindows,
  onOpenWidgets,
}) => {
  const desktopShortcuts = APP_REGISTRY.filter((a) => a.desktopShortcut);
  const darkLabelOnLight = (theme === 'paper' || theme === 'parchment') && wallpaper === 'vector:orbital';
  const labelClass = darkLabelOnLight
    ? 'rounded-md bg-white/75 px-1.5 py-0.5 text-slate-900 font-semibold shadow-sm backdrop-blur-sm'
    : 'rounded-md bg-slate-950/48 px-1.5 py-0.5 text-white font-medium [text-shadow:0_1px_2px_rgba(0,0,0,0.85)] backdrop-blur-[2px]';

  return (
    <>
      <div
        className={`h-full w-full overscroll-contain ${
          isMobile ? 'overflow-y-auto overflow-x-hidden' : 'overflow-x-auto overflow-y-hidden'
        }`}
      >
        <div
          className={`nos-desktop-icons grid p-3 ${
            isMobile
              ? 'grid-cols-3 gap-3 pt-4 pb-6 justify-items-center'
              : 'w-max min-w-fit grid-flow-col gap-x-3 gap-y-1.5'
          }`}
          style={
            isMobile
              ? undefined
              : { gridTemplateRows: `repeat(${desktopRows}, minmax(0, auto))` }
          }
        >
          {(isMobile ? APP_REGISTRY : desktopShortcuts).map((app) => (
            <button
              key={app.id}
              type="button"
              onClick={() => {
                if (isMobile) onOpenApp(app.id);
              }}
              onDoubleClick={() => {
                if (!isMobile) onOpenApp(app.id);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onAppContextMenu(app.id, e.clientX, e.clientY);
              }}
              className="nos-desktop-item nos-desktop-icon-anim group flex w-20 flex-col items-center gap-1 rounded-2xl p-2 text-center hover:bg-[var(--nos-fill-hover)] focus:outline-none focus:ring-2 focus:ring-[var(--nos-primary)]/70"
              title={`${app.name} (Right-click for options)`}
            >
              <span className="nos-icon-badge-wrap">
                <AppIconBadge
                  appId={app.id}
                  size="lg"
                  className="shadow-md transition-transform duration-150 group-hover:scale-105"
                />
              </span>
              <span className={`w-full truncate text-[11px] leading-tight ${labelClass}`}>{app.name}</span>
            </button>
          ))}

          {wrappedApps.map((pkg) => (
            <button
              key={`pwa-${pkg.id}`}
              type="button"
              onClick={() => {
                if (isMobile) onOpenApp('webapp', { webappPkgId: pkg.id });
              }}
              onDoubleClick={() => {
                if (!isMobile) onOpenApp('webapp', { webappPkgId: pkg.id });
              }}
              className="nos-desktop-item nos-desktop-icon-anim group flex w-20 flex-col items-center gap-1 rounded-2xl p-2 text-center hover:bg-[var(--nos-fill-hover)] focus:outline-none focus:ring-2 focus:ring-[var(--nos-primary)]/70"
              title={`${pkg.name} (Wrapped PWA)`}
            >
              <span
                className="nos-icon-badge-wrap flex h-12 w-12 items-center justify-center rounded-[14px] text-lg font-bold text-white shadow-md transition-transform duration-150 group-hover:scale-105"
                style={{ background: `linear-gradient(145deg, ${pkg.accent || '#3b82f6'}, #1e293b)` }}
              >
                {(pkg.shortName || pkg.name || 'A').slice(0, 2).toUpperCase()}
              </span>
              <span className={`w-full truncate text-[11px] leading-tight ${labelClass}`}>{pkg.shortName || pkg.name}</span>
            </button>
          ))}

          {!isMobile &&
            desktopEntries.map((entry) => {
              const targetApp = entry.isDirectory ? 'files' : findAppForFile(entry.name);
              const isSel = selectedDesktopPath === entry.path;
              return (
                <button
                  key={entry.path}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectPath(entry.path);
                    onSetMenu(null);
                  }}
                  onDoubleClick={() => onOpenEntry(entry)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onSelectPath(entry.path);
                    onSetMenu({ x: e.clientX, y: e.clientY, entry });
                  }}
                  className={`nos-desktop-item group flex w-20 flex-col items-center gap-1 rounded-2xl p-2 text-center transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--nos-primary)]/70 ${
                    isSel ? 'bg-[var(--nos-primary)]/28 ring-1 ring-[var(--nos-primary)]/70' : 'hover:bg-[var(--nos-fill-hover)]'
                  }`}
                  title={`${entry.name} (${entry.path})`}
                >
                  {entry.isDirectory ? (
                    <span className="inline-flex h-12 w-12 items-center justify-center rounded-[14px] bg-gradient-to-br from-sky-400 to-blue-700 text-white shadow-lg transition-transform duration-150 group-hover:scale-105">
                      <Folder className="h-6 w-6 fill-current" />
                    </span>
                  ) : (
                    <AppIconBadge
                      appId={targetApp}
                      size="lg"
                      className="shadow-lg transition-transform duration-150 group-hover:scale-105"
                    />
                  )}
                  <span className={`w-full truncate text-[11px] leading-tight ${labelClass}`}>
                    {entry.name}
                  </span>
                </button>
              );
            })}
        </div>
      </div>

      {desktopMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            left: Math.max(8, Math.min(desktopMenu.x, window.innerWidth - 224)),
            top: Math.max(46, Math.min(desktopMenu.y, window.innerHeight - 250)),
          }}
          className="nos-glass-strong nos-no-print fixed z-[85] max-h-[calc(100vh-56px)] w-52 overflow-y-auto overscroll-contain rounded-2xl p-1.5 text-xs shadow-2xl"
          role="menu"
          aria-label="Desktop Context Menu"
        >
          {desktopMenu.entry ? (
            <>
              <div className="truncate px-2.5 py-1 text-[11px] font-semibold text-[var(--nos-muted)]">
                {desktopMenu.entry.name}
              </div>
              <button
                type="button"
                onClick={() => onOpenEntry(desktopMenu.entry!)}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-white/10"
              >
                <Folder className="h-3.5 w-3.5 text-[var(--nos-primary)]" />
                Open
              </button>
              {!desktopMenu.entry.isDirectory && (
                <button
                  type="button"
                  onClick={() => {
                    const p = desktopMenu.entry!.path;
                    onSetMenu(null);
                    onOpenApp('textpad', { path: p });
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-white/10"
                >
                  <FilePlus2 className="h-3.5 w-3.5 text-[var(--nos-primary)]" />
                  Edit in Textpad
                </button>
              )}
              <button
                type="button"
                onClick={() => onRenameEntry(desktopMenu.entry!)}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-white/10"
              >
                <Edit3 className="h-3.5 w-3.5" />
                Rename
              </button>
              <button
                type="button"
                onClick={() => onDeleteEntry(desktopMenu.entry!)}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-red-400 hover:bg-red-500/15"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Move to Trash
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onNewFolder}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-white/10"
              >
                <FolderPlus className="h-3.5 w-3.5 text-[var(--nos-primary)]" />
                New Folder
              </button>
              <button
                type="button"
                onClick={onNewFile}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-white/10"
              >
                <FilePlus2 className="h-3.5 w-3.5 text-[var(--nos-primary)]" />
                New Text File
              </button>
              <div className="my-1 h-px bg-[var(--nos-border)]" />
              <button
                type="button"
                onClick={() => {
                  onSetMenu(null);
                  onRefreshDesktop();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-white/10"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh Desktop
              </button>
              <button
                type="button"
                onClick={() => {
                  onSetMenu(null);
                  onOpenApp('terminal', { path: 'home:/Desktop' }, { forceNewWindow: true });
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-white/10"
              >
                <TermIcon className="h-3.5 w-3.5" />
                Open Terminal Here
              </button>
              <button
                type="button"
                onClick={() => {
                  onSetMenu(null);
                  onOpenApp('files', { path: 'home:/Desktop' });
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-white/10"
              >
                <Folder className="h-3.5 w-3.5" />
                Open Desktop Folder
              </button>
              <div className="my-1 h-px bg-[var(--nos-border)]" />
              <button
                type="button"
                onClick={() => {
                  onSetMenu(null);
                  onTileWindows();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-white/10"
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                Tile Open Windows
              </button>
              {onOpenWidgets && (
                <button
                  type="button"
                  onClick={() => {
                    onSetMenu(null);
                    onOpenWidgets();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-white/10"
                >
                  <LayoutGrid className="h-3.5 w-3.5 text-[var(--nos-primary)]" />
                  Desktop Widgets…
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onSetMenu(null);
                  onOpenApp('settings', { tab: 'wallpaper' });
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-white/10"
              >
                <Paintbrush className="h-3.5 w-3.5" />
                Personalize
              </button>
            </>
          )}
        </div>
      )}
    </>
  );
};
