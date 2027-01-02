import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Grid, LayoutGrid, MoreHorizontal, Share2, Trash2, X } from 'lucide-react';
import { APP_MAP } from '../../lib/apps';
import { formatBadgeCount } from '../../lib/notifications';
import { computeDockWaveTransform } from '../../lib/physics';
import { getShellProfileChrome } from '../../lib/windowManager';
import type { DisplayTier } from '../../hooks/useShellMode';
import type { AppId, UserSettings, WindowLaunchArgs, WindowState } from '../../types/os';
import { AppIconBadge } from '../AppIconBadge';
import { OsIcon } from '../ui/OsIcon';
import { AppContextMenu, type AppMenuTarget } from './AppContextMenu';

interface DockProps {
  dockApps: AppId[];
  windows: WindowState[];
  focusedWindow: WindowState | null;
  unreadByApp: Partial<Record<AppId, number>>;
  isMobile: boolean;
  displayTier?: DisplayTier;
  settings: UserSettings;
  dockMenu: AppMenuTarget | null;
  trashCount?: number;
  bounceAppId?: AppId | null;
  onToggleLauncher: () => void;
  onOpenWidgets?: () => void;
  onOpenTrash?: () => void;
  onDropToTrash?: (path: string) => void;
  onHandoffFocused?: () => void;
  onOpenApp: (appId: AppId, args?: WindowLaunchArgs, opts?: { forceNewWindow?: boolean }) => void;
  onSetDockMenu: (menu: AppMenuTarget | null) => void;
  onCloseAllOfApp: (appId: AppId) => void;
  onTogglePin: (appId: AppId) => void;
  onInspectApp: (appId: AppId) => void;
}

const DESKTOP_BASE_PX = 40;
const DESKTOP_GAP_PX = 6;
const DESKTOP_MAX_SCALE = 1.3;
const DESKTOP_WAVE_RADIUS_PX = 128;

export const Dock: React.FC<DockProps> = ({
  dockApps,
  windows,
  focusedWindow,
  unreadByApp,
  isMobile,
  displayTier = 'desktop',
  settings,
  dockMenu,
  trashCount = 0,
  bounceAppId = null,
  onToggleLauncher,
  onOpenWidgets,
  onOpenTrash,
  onDropToTrash,
  onHandoffFocused,
  onOpenApp,
  onSetDockMenu,
  onCloseAllOfApp,
  onTogglePin,
  onInspectApp,
}) => {
  const [pointerX, setPointerX] = useState<number | null>(null);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [localBounce, setLocalBounce] = useState<string | null>(null);
  const [trashDragOver, setTrashDragOver] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const navRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isMobile && mobileMoreOpen) setMobileMoreOpen(false);
  }, [isMobile, mobileMoreOpen]);

  useEffect(() => {
    if (!mobileMoreOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMoreOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileMoreOpen]);
  const restingCentersRef = useRef<Record<string, number>>({});
  const shellChrome = getShellProfileChrome(settings.shellProfile || 'hybrid');
  const iconsAnimated = settings.animateIcons !== false && !settings.reducedMotion;
  const waveEnabled = !isMobile && iconsAnimated && shellChrome.enableWaveZoom;
  const bounceEnabled = iconsAnimated && shellChrome.enableBounce;
  const baseIconPx =
    displayTier === 'ultrawide'
      ? 46
      : displayTier === 'large-desktop'
        ? 44
        : displayTier === 'tablet'
          ? 42
          : DESKTOP_BASE_PX;
  const desktopBtnCls =
    displayTier === 'ultrawide' || displayTier === 'large-desktop' ? 'h-11 w-11' : 'h-10 w-10';

  useEffect(() => {
    if (!bounceAppId || !bounceEnabled) return;
    setLocalBounce(bounceAppId);
    const t = window.setTimeout(() => setLocalBounce((cur) => (cur === bounceAppId ? null : cur)), 650);
    return () => window.clearTimeout(t);
  }, [bounceAppId, bounceEnabled]);

  const triggerBounce = (key: string) => {
    if (!bounceEnabled) return;
    setLocalBounce(null);
    window.requestAnimationFrame(() => {
      setLocalBounce(key);
      window.setTimeout(() => setLocalBounce((cur) => (cur === key ? null : cur)), 650);
    });
  };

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
      return { sizePx: baseIconPx, scale: 1, liftPx: 0 };
    }
    const centerX = restingCentersRef.current[key];
    if (centerX === undefined) {
      return { sizePx: baseIconPx, scale: 1, liftPx: 0 };
    }
    const { scale, liftY } = computeDockWaveTransform(centerX, pointerX, {
      maxScale: DESKTOP_MAX_SCALE,
      maxLiftPx: 6,
      radiusPx: DESKTOP_WAVE_RADIUS_PX,
    });
    const sizePx = Number((baseIconPx * scale).toFixed(1));
    return { sizePx, scale, liftPx: -liftY };
  };

  const transitionCls = settings.reducedMotion
    ? 'transition-colors duration-0'
    : pointerX !== null
      ? 'transition-[width,height,margin-bottom,background-color] duration-100 ease-out active:scale-95'
      : 'transition-[width,height,margin-bottom,background-color,transform] duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] active:scale-95';

  const launcherWave = getWaveMetrics('__launcher__');
  const widgetsWave = getWaveMetrics('__widgets__');
  const handoffWave = getWaveMetrics('__handoff__');
  const trashWave = getWaveMetrics('__trash__');
  const showTrash = settings.showDockTrash !== false;
  const visibleDockApps = isMobile ? dockApps.slice(0, 4) : dockApps;
  const overflowDockApps = isMobile ? dockApps.slice(4) : [];
  const hasMobileMore = isMobile && (overflowDockApps.length > 0 || showTrash || Boolean(onOpenWidgets));
  const isEdgeBar = !isMobile && (shellChrome.dockShape === 'taskbar' || shellChrome.dockShape === 'bar');
  const navShapeCls =
    shellChrome.dockShape === 'taskbar'
      ? 'w-full justify-center rounded-none border-x-0 border-b-0 px-3 py-1.5 md:h-[52px]'
      : shellChrome.dockShape === 'bar'
        ? 'w-full justify-center rounded-none border-x-0 border-b-0 px-3 py-1 md:h-[48px]'
        : shellChrome.dockShape === 'spatial-pill'
          ? 'rounded-[22px] px-3 py-1.5 md:h-[58px] ring-1 ring-[var(--nos-primary)]/25'
          : 'rounded-2xl px-2.5 py-1.5 md:h-[56px]';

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

      <div
        className={`nos-dock-wrap pointer-events-none fixed inset-x-0 bottom-0 z-50 flex items-end justify-center ${
          isEdgeBar ? 'px-0 pb-0' : 'px-2'
        } ${!isMobile && settings.dockAutoCollapse ? 'group/dock' : ''}`}
        style={isEdgeBar ? { paddingBottom: 'env(safe-area-inset-bottom, 0px)' } : undefined}
      >
        <nav
          ref={navRef}
          data-dock-shape={shellChrome.dockShape}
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
          style={{
            gap: `${DESKTOP_GAP_PX}px`,
            boxShadow: 'var(--nos-shadow-focused)',
          }}
          className={`nos-glass-strong pointer-events-auto flex max-w-full items-center md:items-end ${
            isMobile ? 'overflow-visible' : 'overflow-x-auto md:overflow-visible'
          } ${navShapeCls} ${!isMobile && settings.dockAutoCollapse ? 'nos-dock-autohide' : ''}`}
          aria-label="Application Dock"
        >
          <button
            data-dock-key="__launcher__"
            type="button"
            onClick={() => {
              triggerBounce('__launcher__');
              onToggleLauncher();
            }}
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
            className={`group relative flex shrink-0 items-center justify-center rounded-xl hover:bg-[var(--nos-fill-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nos-primary)]/70 ${transitionCls} ${
              localBounce === '__launcher__' ? 'nos-icon-bounce' : ''
            } ${isMobile ? 'h-11 w-11' : desktopBtnCls}`}
            title="Applications Menu"
          >
            {!isMobile && hoveredKey === '__launcher__' && (
              <span className="nos-glass-strong pointer-events-none absolute -top-9 whitespace-nowrap rounded-lg px-2 py-1 text-[10px] font-medium text-[var(--nos-text)] shadow-sm">
                Applications
              </span>
            )}
            <Grid
              strokeWidth={1.75}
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

          <div className="mx-0.5 mb-2 hidden h-6 w-px shrink-0 bg-[var(--nos-border)] md:block" />

          {visibleDockApps.map((appId) => {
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
                onClick={() => {
                  triggerBounce(appId);
                  onOpenApp(appId);
                }}
                onPointerEnter={() => setHoveredKey(appId)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onSetDockMenu({ appId, x: e.clientX, y: e.clientY });
                }}
                style={{
                  ...(waveEnabled
                    ? {
                        width: `${wave.sizePx}px`,
                        height: `${wave.sizePx}px`,
                        marginBottom: `${wave.liftPx}px`,
                      }
                    : undefined),
                  background: isFocused ? 'var(--nos-fill-active)' : undefined,
                }}
                className={`group relative flex shrink-0 items-center justify-center rounded-xl hover:bg-[var(--nos-fill-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nos-primary)]/70 ${transitionCls} ${
                  localBounce === appId ? 'nos-icon-bounce' : ''
                } ${isMobile ? 'h-11 w-11' : desktopBtnCls}`}
                title={`${def.name}${unreadCount > 0 ? ` (${unreadCount} unread)` : ''} (Right-click for options)`}
              >
                {!isMobile && hoveredKey === appId && (
                  <span className="nos-glass-strong pointer-events-none absolute -top-9 whitespace-nowrap rounded-lg px-2 py-1 text-[10px] font-medium text-[var(--nos-text)] shadow-sm">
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
                    className="font-mono-tabular absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold leading-none text-white shadow-sm ring-2 ring-[var(--nos-bg)]"
                    aria-label={`${unreadCount} unread notifications`}
                  >
                    {formatBadgeCount(unreadCount)}
                  </span>
                )}
                {runCount > 0 && (
                  <span
                    className={`absolute bg-[var(--nos-primary)] transition-[width,opacity] duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] ${
                      shellChrome.indicatorStyle === 'line'
                        ? `-bottom-0.5 h-[3px] rounded-[2px] ${isFocused ? 'w-5 opacity-100' : 'w-2.5 opacity-75'}`
                        : shellChrome.indicatorStyle === 'bar'
                          ? `-bottom-0.5 h-[2px] rounded-none ${isFocused ? 'w-6 opacity-100' : 'w-3 opacity-70'}`
                          : shellChrome.indicatorStyle === 'pill'
                            ? `-bottom-1 h-1 rounded-sm ${runCount > 1 ? 'w-5 opacity-100' : isFocused ? 'w-3.5 opacity-100' : 'w-2 opacity-75'}`
                            : `-bottom-1 h-1 rounded-full ${runCount > 1 ? 'w-4 opacity-100' : isFocused ? 'w-3 opacity-100' : 'w-2 opacity-75'}`
                    }`}
                  />
                )}
              </button>
            );
          })}

          {!isMobile && (onOpenWidgets || showTrash) && (
            <div className="mx-0.5 mb-2 h-6 w-px shrink-0 bg-[var(--nos-border)]" />
          )}

          {hasMobileMore && (
            <button
              data-dock-key="__more__"
              type="button"
              onClick={() => setMobileMoreOpen(true)}
              aria-expanded={mobileMoreOpen}
              aria-haspopup="dialog"
              aria-label="More pinned apps and utilities"
              className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[var(--nos-text)] transition-colors hover:bg-[var(--nos-fill-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nos-focus-ring)]"
            >
              <OsIcon icon={MoreHorizontal} size="lg" />
              {trashCount > 0 && (
                <span
                  className="font-mono-tabular absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--nos-danger)] px-1 text-[9px] font-bold leading-none text-white ring-2 ring-[var(--nos-bg)]"
                  aria-hidden="true"
                >
                  {formatBadgeCount(trashCount)}
                </span>
              )}
            </button>
          )}

          {!isMobile && onOpenWidgets && (
            <button
              data-dock-key="__widgets__"
              type="button"
              onClick={() => {
                triggerBounce('__widgets__');
                onOpenWidgets();
              }}
              onPointerEnter={() => setHoveredKey('__widgets__')}
              style={
                waveEnabled
                  ? {
                      width: `${widgetsWave.sizePx}px`,
                      height: `${widgetsWave.sizePx}px`,
                      marginBottom: `${widgetsWave.liftPx}px`,
                    }
                  : undefined
              }
              className={`group relative flex shrink-0 items-center justify-center rounded-xl hover:bg-[var(--nos-fill-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nos-primary)]/70 ${transitionCls} ${
                localBounce === '__widgets__' ? 'nos-icon-bounce' : ''
              } h-10 w-10`}
              title="Desktop Widgets"
              aria-label="Open Desktop Widgets"
            >
              {hoveredKey === '__widgets__' && (
                <span className="nos-glass-strong pointer-events-none absolute -top-9 whitespace-nowrap rounded-lg px-2 py-1 text-[10px] font-medium text-[var(--nos-text)] shadow-sm">
                  Widgets
                </span>
              )}
              <span
                style={{ background: 'var(--nos-fill-active)', borderColor: 'var(--nos-border)' }}
                className="flex h-8 w-8 items-center justify-center rounded-[10px] border text-[var(--nos-primary)]"
              >
                <OsIcon icon={LayoutGrid} size="sm" />
              </span>
            </button>
          )}

          {!isMobile && shellChrome.showHandoffShortcut && onHandoffFocused && (
            <button
              data-dock-key="__handoff__"
              type="button"
              onClick={() => {
                triggerBounce('__handoff__');
                onHandoffFocused();
              }}
              onPointerEnter={() => setHoveredKey('__handoff__')}
              style={
                waveEnabled
                  ? {
                      width: `${handoffWave.sizePx}px`,
                      height: `${handoffWave.sizePx}px`,
                      marginBottom: `${handoffWave.liftPx}px`,
                    }
                  : undefined
              }
              className={`group relative flex shrink-0 items-center justify-center rounded-xl hover:bg-[var(--nos-fill-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nos-primary)]/70 ${transitionCls} ${
                localBounce === '__handoff__' ? 'nos-icon-bounce' : ''
              } h-10 w-10`}
              title="Harmony Super Device Window Handoff"
              aria-label="Send focused window to Continuity device"
            >
              {hoveredKey === '__handoff__' && (
                <span className="nos-glass-strong pointer-events-none absolute -top-9 whitespace-nowrap rounded-lg px-2 py-1 text-[10px] font-medium text-[var(--nos-text)] shadow-sm">
                  Super Device
                </span>
              )}
              <span
                style={{ background: 'var(--nos-primary-soft)', borderColor: 'var(--nos-primary)' }}
                className="flex h-8 w-8 items-center justify-center rounded-[10px] border text-[var(--nos-primary)]"
              >
                <OsIcon icon={Share2} size="sm" />
              </span>
            </button>
          )}

          {!isMobile && showTrash && (
            <button
              data-dock-key="__trash__"
              type="button"
              onClick={() => {
                triggerBounce('__trash__');
                onOpenTrash?.();
              }}
              onPointerEnter={() => setHoveredKey('__trash__')}
              onDragOver={(e) => {
                e.preventDefault();
                setTrashDragOver(true);
              }}
              onDragLeave={() => setTrashDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setTrashDragOver(false);
                const droppedPath = e.dataTransfer.getData('text/nos-vfs-path') || e.dataTransfer.getData('text/plain');
                if (droppedPath && (droppedPath.startsWith('home:/') || droppedPath.startsWith('opfs:/'))) {
                  triggerBounce('__trash__');
                  onDropToTrash?.(droppedPath);
                }
              }}
              style={
                waveEnabled
                  ? {
                      width: `${trashWave.sizePx}px`,
                      height: `${trashWave.sizePx}px`,
                      marginBottom: `${trashWave.liftPx}px`,
                    }
                  : undefined
              }
              className={`group relative flex shrink-0 items-center justify-center rounded-xl hover:bg-[var(--nos-fill-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nos-primary)]/70 ${transitionCls} ${
                localBounce === '__trash__' ? 'nos-icon-bounce' : ''
              } ${trashDragOver ? 'nos-trash-dragover ring-2 ring-[var(--nos-danger)]/60' : ''} ${
                isMobile ? 'h-11 w-11' : desktopBtnCls
              }`}
              title={trashCount > 0 ? `Trash (${trashCount} item${trashCount === 1 ? '' : 's'})` : 'Trash (Empty)'}
              aria-label={`Trash, ${trashCount} items`}
            >
              {!isMobile && hoveredKey === '__trash__' && (
                <span className="nos-glass-strong pointer-events-none absolute -top-9 whitespace-nowrap rounded-lg px-2 py-1 text-[10px] font-medium text-[var(--nos-text)] shadow-sm">
                  Trash{trashCount > 0 ? ` (${trashCount})` : ''}
                </span>
              )}
              <span
                style={{
                  background: trashCount > 0
                    ? 'color-mix(in srgb, var(--nos-danger) 16%, var(--nos-fill))'
                    : 'var(--nos-fill-active)',
                  borderColor: trashDragOver ? 'var(--nos-danger)' : 'var(--nos-border)',
                  color: trashCount > 0 ? 'var(--nos-text-danger)' : 'var(--nos-muted)',
                }}
                className="flex h-8 w-8 items-center justify-center rounded-[10px] border transition-colors"
              >
                <OsIcon icon={Trash2} size="sm" />
              </span>
              {trashCount > 0 && (
                <span
                  className="font-mono-tabular absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--nos-danger)] px-1 text-[9px] font-bold leading-none text-white shadow-sm ring-2 ring-[var(--nos-bg)]"
                >
                  {formatBadgeCount(trashCount)}
                </span>
              )}
            </button>
          )}
        </nav>
      </div>

      {mobileMoreOpen && (
        <div
          className="nos-no-print fixed inset-0 z-[88] flex flex-col justify-end md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="More pinned apps"
        >
          <button
            type="button"
            aria-label="Close app overflow sheet"
            onClick={() => setMobileMoreOpen(false)}
            className="absolute inset-0 bg-[var(--nos-scrim)] backdrop-blur-[2px]"
          />
          <div
            className="nos-glass-strong relative z-10 flex max-h-[75vh] flex-col overflow-hidden rounded-t-3xl border border-b-0 border-[var(--nos-border-strong)] shadow-[inset_0_1px_0_var(--nos-rim-highlight),var(--nos-shadow-focused)]"
            style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' }}
          >
            <div className="shrink-0 pt-2.5">
              <div className="mx-auto h-1 w-10 rounded-full bg-[var(--nos-border-strong)]" aria-hidden="true" />
              <div className="flex items-center justify-between px-4 py-2">
                <span className="text-sm font-semibold text-[var(--nos-text)]">More Apps &amp; Utilities</span>
                <button
                  type="button"
                  onClick={() => setMobileMoreOpen(false)}
                  aria-label="Close more apps"
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-[var(--nos-muted)] hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]"
                >
                  <OsIcon icon={X} size="md" />
                </button>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-2 overflow-y-auto px-4 pb-2 pt-1">
              {overflowDockApps.map((appId) => {
                const def = APP_MAP[appId];
                if (!def) return null;
                return (
                  <button
                    key={appId}
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      onOpenApp(appId);
                    }}
                    className="flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-2xl p-2 text-center transition-colors hover:bg-[var(--nos-fill-hover)]"
                  >
                    <AppIconBadge appId={appId} size="md" />
                    <span className="w-full truncate text-[11px] font-medium text-[var(--nos-text)]">
                      {def.name}
                    </span>
                  </button>
                );
              })}
              {onOpenWidgets && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    onOpenWidgets();
                  }}
                  className="flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-2xl p-2 text-center transition-colors hover:bg-[var(--nos-fill-hover)]"
                >
                  <span className="flex h-10 w-10 items-center justify-center rounded-[12px] border border-[var(--nos-border)] bg-[var(--nos-fill-active)] text-[var(--nos-primary)]">
                    <OsIcon icon={LayoutGrid} size="lg" />
                  </span>
                  <span className="w-full truncate text-[11px] font-medium text-[var(--nos-text)]">Widgets</span>
                </button>
              )}
              {showTrash && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    onOpenTrash?.();
                  }}
                  className="flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-2xl p-2 text-center transition-colors hover:bg-[var(--nos-fill-hover)]"
                >
                  <span
                    className={`flex h-10 w-10 items-center justify-center rounded-[12px] border border-[var(--nos-border)] ${
                      trashCount > 0 ? 'bg-[var(--nos-danger-soft)] text-[var(--nos-text-danger)]' : 'bg-[var(--nos-fill-active)] text-[var(--nos-muted)]'
                    }`}
                  >
                    <OsIcon icon={Trash2} size="lg" />
                  </span>
                  <span className="w-full truncate text-[11px] font-medium text-[var(--nos-text)]">
                    Trash{trashCount > 0 ? ` (${trashCount})` : ''}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
