import React, { useRef, useState } from 'react';
import { Grid } from 'lucide-react';
import { APP_MAP } from '../../lib/apps';
import { formatBadgeCount } from '../../lib/notifications';
import { computeDockWaveTransform } from '../../lib/physics';
import type { AppId, UserSettings, WindowLaunchArgs, WindowState } from '../../types/os';
import { AppIconBadge } from '../AppIconBadge';
import { AppContextMenu, type AppMenuTarget } from './AppContextMenu';

interface DockProps {
  dockApps: AppId[];
  windows: WindowState[];
  focusedWindow: WindowState | null;
  unreadByApp: Partial<Record<AppId, number>>;
  isMobile: boolean;
  settings: UserSettings;
  dockMenu: AppMenuTarget | null;
  onToggleLauncher: () => void;
  onOpenApp: (appId: AppId, args?: WindowLaunchArgs, opts?: { forceNewWindow?: boolean }) => void;
  onSetDockMenu: (menu: AppMenuTarget | null) => void;
  onCloseAllOfApp: (appId: AppId) => void;
  onTogglePin: (appId: AppId) => void;
  onInspectApp: (appId: AppId) => void;
}

export const Dock: React.FC<DockProps> = ({
  dockApps,
  windows,
  focusedWindow,
  unreadByApp,
  isMobile,
  settings,
  dockMenu,
  onToggleLauncher,
  onOpenApp,
  onSetDockMenu,
  onCloseAllOfApp,
  onTogglePin,
  onInspectApp,
}) => {
  const [pointerX, setPointerX] = useState<number | null>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const waveEnabled = !isMobile && !settings.reducedMotion;

  const getWaveStyle = (key: string): React.CSSProperties | undefined => {
    if (!waveEnabled || pointerX === null) return undefined;
    const el = itemRefs.current[key];
    if (!el) return undefined;
    const rect = el.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const { scale, liftY } = computeDockWaveTransform(centerX, pointerX, {
      maxScale: 1.24,
      maxLiftPx: 7,
      radiusPx: 112,
    });
    return {
      transform: `translate3d(0, ${liftY}px, 0) scale(${scale})`,
    };
  };

  return (
    <>
      <AppContextMenu
        menu={dockMenu}
        windows={windows}
        settings={settings}
        anchorBottom
        onClose={() => onSetDockMenu(null)}
        onOpenApp={onOpenApp}
        onTogglePin={onTogglePin}
        onCloseAllOfApp={onCloseAllOfApp}
        onInspectApp={onInspectApp}
      />

      <div className="nos-dock-wrap fixed inset-x-0 bottom-0 z-50 flex items-end justify-center pointer-events-none px-2">
        <nav
          onClick={(e) => e.stopPropagation()}
          onPointerMove={(e) => {
            if (!waveEnabled) return;
            setPointerX(e.clientX);
          }}
          onPointerLeave={() => {
            if (pointerX !== null) setPointerX(null);
          }}
          className="nos-glass-strong pointer-events-auto flex max-w-full items-center gap-1.5 overflow-x-auto overscroll-x-contain rounded-2xl px-2.5 py-1.5 shadow-2xl"
          aria-label="Application Dock"
        >
          <button
            ref={(el) => {
              itemRefs.current.__launcher__ = el;
            }}
            type="button"
            onClick={onToggleLauncher}
            style={getWaveStyle('__launcher__')}
            className={`flex shrink-0 origin-bottom items-center justify-center rounded-xl hover:bg-white/12 ${
              settings.reducedMotion
                ? 'transition-colors duration-0'
                : 'transition-[transform,background-color] duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] active:scale-90'
            } ${isMobile ? 'h-11 w-11' : 'h-10 w-10'}`}
            title="Applications Menu"
          >
            <Grid className="h-5 w-5 text-[var(--nos-primary)]" />
          </button>
          <div className="mx-0.5 h-6 w-px shrink-0 bg-[var(--nos-border)]" />
          {dockApps.map((appId) => {
            const def = APP_MAP[appId];
            if (!def) return null;
            const runCount = windows.filter((w) => w.appId === appId).length;
            const unreadCount = unreadByApp[appId] || 0;
            const isFocused = focusedWindow?.appId === appId && !focusedWindow.minimized;
            return (
              <button
                key={appId}
                ref={(el) => {
                  itemRefs.current[appId] = el;
                }}
                type="button"
                onClick={() => onOpenApp(appId)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onSetDockMenu({ appId, x: e.clientX, y: e.clientY });
                }}
                style={getWaveStyle(appId)}
                className={`group relative flex shrink-0 origin-bottom items-center justify-center rounded-xl hover:bg-white/10 ${
                  settings.reducedMotion
                    ? 'transition-colors duration-0'
                    : 'transition-[transform,background-color] duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] active:scale-95'
                } ${isMobile ? 'h-11 w-11' : 'h-10 w-10'} ${isFocused ? 'bg-white/14' : ''}`}
                title={`${def.name}${unreadCount > 0 ? ` (${unreadCount} unread)` : ''} (Right-click for options)`}
              >
                <AppIconBadge appId={appId} size="sm" />
                {unreadCount > 0 && (
                  <span
                    className="font-mono-tabular absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full border border-[#070b14] bg-red-500 px-1 text-[9px] font-bold leading-none text-white shadow"
                    aria-label={`${unreadCount} unread notifications`}
                  >
                    {formatBadgeCount(unreadCount)}
                  </span>
                )}
                {runCount > 0 && (
                  <span
                    className={`absolute -bottom-0.5 h-1 rounded-full bg-[var(--nos-primary)] transition-[width,opacity] duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] ${
                      runCount > 1 ? 'w-4 opacity-100' : isFocused ? 'w-3 opacity-100' : 'w-2 opacity-80'
                    }`}
                  />
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </>
  );
};
