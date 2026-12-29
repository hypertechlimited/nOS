import React, { useCallback, useRef, useState } from 'react';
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

const DESKTOP_BASE_PX = 40;
const DESKTOP_GAP_PX = 6;
const DESKTOP_MAX_SCALE = 1.32;
const DESKTOP_WAVE_RADIUS_PX = 128;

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
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const restingCentersRef = useRef<Record<string, number>>({});
  const waveEnabled = !isMobile && !settings.reducedMotion;

  /**
   * Snapshot resting (un-magnified) horizontal icon centers when the pointer enters
   * so neighboring icons part smoothly without feedback jitter.
   */
  const captureRestingCenters = useCallback(() => {
    const nav = navRef.current;
    if (!nav) return;
    const buttons = nav.querySelectorAll<HTMLButtonElement>('[data-dock-key]');
    const next: Record<string, number> = {};
    buttons.forEach((btn) => {
      const key = btn.dataset.dockKey;
      if (!key) return;
      const rect = btn.getBoundingClientRect();
      next[key] = rect.left + rect.width / 2;
    });
    restingCentersRef.current = next;
  }, []);

  const getWaveMetrics = (key: string): { sizePx: number; scale: number; liftPx: number } => {
    if (!waveEnabled || pointerX === null) {
      return { sizePx: DESKTOP_BASE_PX, scale: 1, liftPx: 0 };
    }
    const centerX = restingCentersRef.current[key];
    if (centerX === undefined) {
      return { sizePx: DESKTOP_BASE_PX, scale: 1, liftPx: 0 };
    }
    const { scale, liftY } = computeDockWaveTransform(centerX, pointerX, {
      maxScale: DESKTOP_MAX_SCALE,
      maxLiftPx: 6,
      radiusPx: DESKTOP_WAVE_RADIUS_PX,
    });
    const sizePx = Number((DESKTOP_BASE_PX * scale).toFixed(1));
    return { sizePx, scale, liftPx: -liftY };
  };

  const transitionCls = settings.reducedMotion
    ? 'transition-colors duration-0'
    : pointerX !== null
      ? 'transition-[width,height,margin-bottom,background-color] duration-100 ease-out active:scale-95'
      : 'transition-[width,height,margin-bottom,background-color,transform] duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] active:scale-95';

  const launcherWave = getWaveMetrics('__launcher__');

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

      <div className="nos-dock-wrap pointer-events-none fixed inset-x-0 bottom-0 z-50 flex items-end justify-center px-2">
        <nav
          ref={navRef}
          onClick={(e) => e.stopPropagation()}
          onPointerEnter={(e) => {
            if (!waveEnabled) return;
            captureRestingCenters();
            setPointerX(e.clientX);
          }}
          onPointerMove={(e) => {
            if (!waveEnabled) return;
            if (Object.keys(restingCentersRef.current).length === 0) {
              captureRestingCenters();
            }
            setPointerX(e.clientX);
          }}
          onPointerLeave={() => {
            setPointerX(null);
            setHoveredKey(null);
            restingCentersRef.current = {};
          }}
          style={{ gap: `${DESKTOP_GAP_PX}px` }}
          className="nos-glass-strong pointer-events-auto flex max-w-full items-end overflow-x-auto rounded-2xl px-2.5 py-1.5 shadow-2xl md:h-[54px] md:overflow-visible"
          aria-label="Application Dock"
        >
          <button
            data-dock-key="__launcher__"
            type="button"
            onClick={onToggleLauncher}
            onPointerEnter={() => setHoveredKey('__launcher__')}
            style={
              waveEnabled
                ? {
                    width: `${launcherWave.sizePx}px`,
                    height: `${launcherWave.sizePx}px`,
                    marginBottom: `${launcherWave.liftPx}px`,
                  }
                : undefined
            }
            className={`group relative flex shrink-0 items-center justify-center rounded-xl hover:bg-white/12 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nos-primary)]/70 ${transitionCls} ${
              isMobile ? 'h-11 w-11' : 'h-10 w-10'
            }`}
            title="Applications Menu"
          >
            {!isMobile && hoveredKey === '__launcher__' && (
              <span className="nos-glass-strong pointer-events-none absolute -top-9 whitespace-nowrap rounded-lg px-2 py-1 text-[10px] font-medium text-[var(--nos-text)] shadow-lg">
                Applications
              </span>
            )}
            <Grid
              className="text-[var(--nos-primary)]"
              style={
                waveEnabled
                  ? {
                      width: `${Math.round(20 * launcherWave.scale)}px`,
                      height: `${Math.round(20 * launcherWave.scale)}px`,
                    }
                  : { width: 20, height: 20 }
              }
            />
          </button>

          <div className="mx-0.5 mb-2 h-6 w-px shrink-0 bg-[var(--nos-border)]" />

          {dockApps.map((appId) => {
            const def = APP_MAP[appId];
            if (!def) return null;
            const runCount = windows.filter((w) => w.appId === appId).length;
            const unreadCount = unreadByApp[appId] || 0;
            const isFocused = focusedWindow?.appId === appId && !focusedWindow.minimized;
            const wave = getWaveMetrics(appId);

            return (
              <button
                key={appId}
                data-dock-key={appId}
                type="button"
                onClick={() => onOpenApp(appId)}
                onPointerEnter={() => setHoveredKey(appId)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onSetDockMenu({ appId, x: e.clientX, y: e.clientY });
                }}
                style={
                  waveEnabled
                    ? {
                        width: `${wave.sizePx}px`,
                        height: `${wave.sizePx}px`,
                        marginBottom: `${wave.liftPx}px`,
                      }
                    : undefined
                }
                className={`group relative flex shrink-0 items-center justify-center rounded-xl hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nos-primary)]/70 ${transitionCls} ${
                  isMobile ? 'h-11 w-11' : 'h-10 w-10'
                } ${isFocused ? 'bg-white/14' : ''}`}
                title={`${def.name}${unreadCount > 0 ? ` (${unreadCount} unread)` : ''} (Right-click for options)`}
              >
                {!isMobile && hoveredKey === appId && (
                  <span className="nos-glass-strong pointer-events-none absolute -top-9 whitespace-nowrap rounded-lg px-2 py-1 text-[10px] font-medium text-[var(--nos-text)] shadow-lg">
                    {def.name}
                  </span>
                )}
                <AppIconBadge
                  appId={appId}
                  size="sm"
                  fluid={waveEnabled}
                />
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
                    className={`absolute -bottom-1 h-1 rounded-full bg-[var(--nos-primary)] transition-[width,opacity] duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] ${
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
