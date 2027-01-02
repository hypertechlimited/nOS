import React, { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, CopyPlus, Maximize2, Minimize2, Minus, RotateCcw, Share2, X } from 'lucide-react';
import { APP_MAP } from '../lib/apps';
import { SPRING_PRESETS } from '../lib/physics';
import type { SoundKind } from '../lib/sound';
import { SNAP_ZONE_LABELS } from '../lib/windowManager';
import {
  computeDockMinimizeTransform,
  computeFlipDelta,
  computeGenieCloseKeyframes,
  computeScaleCloseKeyframes,
  resolveLayoutMorphMs,
} from '../lib/windowMotion';
import { nativeKernel } from '../services/kernel';
import type {
  AppId,
  ContinuityTarget,
  LayoutMode,
  PublicUser,
  ResizeEdge,
  SnapPreviewZone,
  SnapZone,
  ToastItem,
  UserSettings,
  WindowBounds,
  WindowLaunchArgs,
  WindowManagerBridge,
  WindowState,
} from '../types/os';
import { AppIconBadge } from './AppIconBadge';
import { ErrorBoundary } from './ErrorBoundary';

const RESIZE_HANDLES: Array<{ edge: ResizeEdge; className: string; cursor: string }> = [
  { edge: 'n', className: 'left-3 right-3 top-0 h-1.5', cursor: 'ns-resize' },
  { edge: 's', className: 'bottom-0 left-3 right-3 h-1.5', cursor: 'ns-resize' },
  { edge: 'w', className: 'bottom-3 left-0 top-3 w-1.5', cursor: 'ew-resize' },
  { edge: 'e', className: 'bottom-3 right-0 top-3 w-1.5', cursor: 'ew-resize' },
  { edge: 'nw', className: 'left-0 top-0 h-3.5 w-3.5', cursor: 'nwse-resize' },
  { edge: 'ne', className: 'right-0 top-0 h-3.5 w-3.5', cursor: 'nesw-resize' },
  { edge: 'sw', className: 'bottom-0 left-0 h-3.5 w-3.5', cursor: 'nesw-resize' },
  { edge: 'se', className: 'bottom-0 right-0 h-4 w-4', cursor: 'nwse-resize' },
];

export interface WindowFrameProps {
  win: WindowState;
  isFocused: boolean;
  isMobile: boolean;
  isInteracting?: boolean;
  isMinimizing?: boolean;
  isRestoring?: boolean;
  isClosing?: boolean;
  layoutMode: LayoutMode;
  user: PublicUser;
  settings: UserSettings;
  windowManagerBridge?: WindowManagerBridge;
  onFocus: (id: string) => void;
  onStartMove: (win: WindowState, clientX: number, clientY: number) => void;
  onStartResize: (win: WindowState, edge: ResizeEdge, clientX: number, clientY: number) => void;
  onOpenApp: (appId: AppId, args?: WindowLaunchArgs, opts?: { forceNewWindow?: boolean }) => void;
  onSnap: (id: string, side: SnapZone) => void;
  onPreviewSnapZone?: (zone: SnapPreviewZone) => void;
  onMinimize: (id: string) => void;
  onToggleMaximize: (id: string) => void;
  onClose: (id: string) => void;
  onResetBounds: (id: string) => void;
  onTileWindows?: () => void;
  onMoveToWorkspace?: (id: string, ws: number) => void;
  onHandoffWindow?: (win: WindowState, target: ContinuityTarget) => void;
  onTitleChange: (id: string, title: string) => void;
  onWindowError: (id: string, message: string) => void;
  onWindowRecover: (id: string) => void;
  updateSettings: (patch: Partial<UserSettings>) => Promise<void>;
  recordRecent: (path: string, appId: AppId) => void;
  notify: (message: string, tone?: ToastItem['tone']) => void;
  playSound: (kind: SoundKind) => void;
  onSignOut: () => Promise<void>;
}

/**
 * Memoized window frame isolating each app's React subtree so dragging or
 * resizing one window never triggers sibling window re-renders.
 */
export const WindowFrame = React.memo<WindowFrameProps>(
  ({
    win,
    isFocused,
    isMobile,
    isInteracting = false,
    isMinimizing = false,
    isRestoring = false,
    isClosing = false,
    layoutMode,
    user,
    settings,
    windowManagerBridge,
    onFocus,
    onStartMove,
    onStartResize,
    onOpenApp,
    onSnap,
    onPreviewSnapZone,
    onMinimize,
    onToggleMaximize,
    onClose,
    onResetBounds,
    onTileWindows,
    onMoveToWorkspace,
    onHandoffWindow,
    onTitleChange,
    onWindowError,
    onWindowRecover,
    updateSettings,
    recordRecent,
    notify,
    playSound,
    onSignOut,
  }) => {
    const def = APP_MAP[win.appId];
    const AppComponent = def.component;
    const titleId = `nos-win-title-${win.id}`;
    const [snapOpen, setSnapOpen] = useState(false);
    const frameRef = useRef<HTMLElement | null>(null);
    const prevRectRef = useRef<WindowBounds | null>(null);
    const activeAnimRef = useRef<Animation | null>(null);
    const hoverTimerRef = useRef<number | null>(null);
    const closeTimerRef = useRef<number | null>(null);

    const layoutKey = isMobile
      ? 'mobile'
      : win.maximized
        ? 'max'
        : win.snapped !== 'none'
          ? `snap:${win.snapped}`
          : `float:${win.x},${win.y},${win.width},${win.height}`;

    useEffect(() => {
      return () => {
        if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
        if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
        activeAnimRef.current?.cancel();
        onPreviewSnapZone?.(null);
      };
    }, [onPreviewSnapZone]);

    const mountedAnimDoneRef = useRef(false);

    // Dock-origin expressive launch animation with selectable presets and Eco auto-downgrade
    useLayoutEffect(() => {
      if (mountedAnimDoneRef.current) return;
      mountedAnimDoneRef.current = true;
      const el = frameRef.current;
      if (!el || isRestoring) return;

      const ecoDowngrade =
        settings.ecoAutoMinimalMotion !== false && nativeKernel.getPowerProfile() === 'eco';
      const rawPreset = settings.reducedMotion ? 'instant' : settings.windowAnimation || 'spring';
      const preset = ecoDowngrade && rawPreset !== 'instant' ? 'minimal' : rawPreset;
      if (preset === 'instant') return;

      try {
        if (preset === 'minimal') {
          const anim = el.animate(
            [
              { opacity: 0, transform: 'translate3d(0, 6px, 0) scale(0.99)' },
              { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
            ],
            { duration: 150, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' }
          );
          activeAnimRef.current = anim;
          return;
        }
        if (preset === 'glass') {
          const anim = el.animate(
            [
              { opacity: 0, transform: 'scale(0.94)', filter: 'blur(10px)' },
              { opacity: 1, transform: 'scale(1)', filter: 'blur(0px)' },
            ],
            { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' }
          );
          activeAnimRef.current = anim;
          return;
        }
        // 'spring' — launch directly from the matching Dock icon when visible
        if (!isMobile) {
          const dockBtn =
            document.querySelector<HTMLElement>(`[data-dock-key="${win.appId}"]`) ||
            document.querySelector<HTMLElement>('.nos-dock-wrap nav');
          const winRect = el.getBoundingClientRect();
          const dockRect = dockBtn?.getBoundingClientRect() || null;
          if (dockRect && winRect.width > 0 && winRect.height > 0) {
            const dx = dockRect.left + dockRect.width / 2 - (winRect.left + winRect.width / 2);
            const dy = dockRect.top + dockRect.height / 2 - (winRect.top + winRect.height / 2);
            const anim = el.animate(
              [
                {
                  opacity: 0.18,
                  transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(0.18)`,
                  transformOrigin: 'center center',
                },
                {
                  opacity: 1,
                  transform: 'translate3d(0, -4px, 0) scale(1.018)',
                  offset: 0.72,
                  transformOrigin: 'center center',
                },
                {
                  opacity: 1,
                  transform: 'translate3d(0, 0, 0) scale(1)',
                  transformOrigin: 'center center',
                },
              ],
              {
                duration: 290,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                fill: 'none',
              }
            );
            activeAnimRef.current = anim;
            return;
          }
        }
        const fallback = el.animate(
          [
            { opacity: 0, transform: 'translate3d(0, 14px, 0) scale(0.94)' },
            { opacity: 1, transform: 'translate3d(0, -2px, 0) scale(1.012)', offset: 0.74 },
            { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
          ],
          { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' }
        );
        activeAnimRef.current = fallback;
      } catch {
        // Ignore if WAAPI unavailable
      }
    }, [isMobile, isRestoring, settings.ecoAutoMinimalMotion, settings.reducedMotion, settings.windowAnimation, win.appId]);

    // Smooth compositor-only FLIP animation whenever snap/maximize/tile/reset bounds change
    useLayoutEffect(() => {
      const el = frameRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const next: WindowBounds = {
        x: rect.left,
        y: rect.top,
        width: rect.width,
        height: rect.height,
      };
      const prev = prevRectRef.current;
      prevRectRef.current = next;

      if (isInteracting || isMobile || settings.reducedMotion || !prev) {
        return;
      }

      const delta = computeFlipDelta(prev, next);
      if (!delta) return;

      const preset = SPRING_PRESETS[settings.physicsPreset || 'fluid'] || SPRING_PRESETS.fluid;
      const durationMs = resolveLayoutMorphMs(preset.durationMs, settings.reducedMotion);
      if (durationMs <= 0) return;

      try {
        activeAnimRef.current?.cancel();
        const anim = el.animate(
          [
            { transform: delta.transform, transformOrigin: 'top left' },
            { transform: 'translate3d(0px, 0px, 0px) scale(1, 1)', transformOrigin: 'top left' },
          ],
          {
            duration: durationMs,
            easing: preset.cssCurve.includes('1.56') || preset.cssCurve.includes('1.65') || preset.cssCurve.includes('1.78')
              ? 'cubic-bezier(0.22, 1, 0.36, 1)'
              : preset.cssCurve,
            fill: 'none',
          }
        );
        activeAnimRef.current = anim;
        anim.onfinish = () => {
          if (activeAnimRef.current === anim) activeAnimRef.current = null;
        };
      } catch {
        // Ignore if Web Animations API is unavailable
      }
    }, [layoutKey, isInteracting, isMobile, settings.physicsPreset, settings.reducedMotion]);

    // Genie-style minimize & restore animation directly toward/from the app's Dock button
    useLayoutEffect(() => {
      const el = frameRef.current;
      if (!el || isMobile || settings.reducedMotion || (!isMinimizing && !isRestoring)) return;
      const dockBtn =
        document.querySelector<HTMLElement>(`[data-dock-key="${win.appId}"]`) ||
        document.querySelector<HTMLElement>('.nos-dock-wrap nav');
      const winRect = el.getBoundingClientRect();
      const dockRect = dockBtn?.getBoundingClientRect() || null;
      const vec = computeDockMinimizeTransform(winRect, dockRect);
      const durationMs = isMinimizing ? 250 : 280;

      try {
        activeAnimRef.current?.cancel();
        const anim = el.animate(
          isMinimizing
            ? [
                { transform: 'translate3d(0px, 0px, 0) scale(1, 1)', opacity: 1, transformOrigin: 'center center' },
                { transform: vec.transform, opacity: 0.08, transformOrigin: 'center center' },
              ]
            : [
                { transform: vec.transform, opacity: 0.12, transformOrigin: 'center center' },
                { transform: 'translate3d(0px, 0px, 0) scale(1.015, 1.015)', opacity: 1, offset: 0.78, transformOrigin: 'center center' },
                { transform: 'translate3d(0px, 0px, 0) scale(1, 1)', opacity: 1, transformOrigin: 'center center' },
              ],
          {
            duration: durationMs,
            easing: isMinimizing ? 'cubic-bezier(0.32, 0.04, 0.52, 0.92)' : 'cubic-bezier(0.18, 0.94, 0.28, 1)',
            fill: isMinimizing ? 'forwards' : 'none',
          }
        );
        activeAnimRef.current = anim;
        anim.onfinish = () => {
          if (activeAnimRef.current === anim) activeAnimRef.current = null;
        };
      } catch {
        // Ignore if WAAPI unavailable
      }
    }, [isMinimizing, isRestoring, isMobile, settings.reducedMotion, win.appId]);

    // Smooth genie-to-dock or scale-down closing animation
    useLayoutEffect(() => {
      const el = frameRef.current;
      if (!el || !isClosing || settings.reducedMotion) return;
      const ecoDowngrade =
        settings.ecoAutoMinimalMotion !== false && nativeKernel.getPowerProfile() === 'eco';
      const preferred = settings.windowCloseAnimation || 'genie';
      const mode = isMobile || ecoDowngrade ? 'scale' : preferred;

      try {
        activeAnimRef.current?.cancel();
        if (mode === 'genie') {
          const dockBtn =
            document.querySelector<HTMLElement>(`[data-dock-key="${win.appId}"]`) ||
            document.querySelector<HTMLElement>('.nos-dock-wrap nav');
          const winRect = el.getBoundingClientRect();
          const dockRect = dockBtn?.getBoundingClientRect() || null;
          const keyframes = computeGenieCloseKeyframes(winRect, dockRect);
          const anim = el.animate(keyframes, {
            duration: 300,
            easing: 'cubic-bezier(0.32, 0.04, 0.48, 0.94)',
            fill: 'forwards',
          });
          activeAnimRef.current = anim;
          anim.onfinish = () => {
            if (activeAnimRef.current === anim) activeAnimRef.current = null;
          };
          return;
        }
        const anim = el.animate(computeScaleCloseKeyframes(), {
          duration: 205,
          easing: 'cubic-bezier(0.32, 0.04, 0.52, 0.92)',
          fill: 'forwards',
        });
        activeAnimRef.current = anim;
        anim.onfinish = () => {
          if (activeAnimRef.current === anim) activeAnimRef.current = null;
        };
      } catch {
        // Fallback CSS animation handles closing if WAAPI is unavailable
      }
    }, [
      isClosing,
      isMobile,
      settings.ecoAutoMinimalMotion,
      settings.reducedMotion,
      settings.windowCloseAnimation,
      win.appId,
    ]);

    const scheduleSnapOpen = () => {
      if (isMobile) return;
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      if (!snapOpen && hoverTimerRef.current === null) {
        hoverTimerRef.current = window.setTimeout(() => {
          setSnapOpen(true);
          hoverTimerRef.current = null;
        }, 280);
      }
    };

    const scheduleSnapClose = () => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
        hoverTimerRef.current = null;
      }
      onPreviewSnapZone?.(null);
      closeTimerRef.current = window.setTimeout(() => {
        setSnapOpen(false);
        closeTimerRef.current = null;
      }, 220);
    };

    const handleTitle = useCallback(
      (title: string) => {
        onTitleChange(win.id, title);
      },
      [onTitleChange, win.id]
    );

    let frameStyle: React.CSSProperties;
    if (isMobile || win.maximized) {
      frameStyle = {
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        borderRadius: isMobile ? 0 : 14,
        zIndex: win.zIndex,
      };
    } else if (win.snapped === 'left') {
      frameStyle = {
        top: 6,
        left: 6,
        width: 'calc(50% - 9px)',
        bottom: 6,
        zIndex: win.zIndex,
      };
    } else if (win.snapped === 'right') {
      frameStyle = {
        top: 6,
        left: 'calc(50% + 3px)',
        width: 'calc(50% - 9px)',
        bottom: 6,
        zIndex: win.zIndex,
      };
    } else if (win.snapped === 'top-left') {
      frameStyle = {
        top: 6,
        left: 6,
        width: 'calc(50% - 9px)',
        height: 'calc(50% - 9px)',
        zIndex: win.zIndex,
      };
    } else if (win.snapped === 'top-right') {
      frameStyle = {
        top: 6,
        left: 'calc(50% + 3px)',
        width: 'calc(50% - 9px)',
        height: 'calc(50% - 9px)',
        zIndex: win.zIndex,
      };
    } else if (win.snapped === 'bottom-left') {
      frameStyle = {
        top: 'calc(50% + 3px)',
        left: 6,
        width: 'calc(50% - 9px)',
        height: 'calc(50% - 9px)',
        zIndex: win.zIndex,
      };
    } else if (win.snapped === 'bottom-right') {
      frameStyle = {
        top: 'calc(50% + 3px)',
        left: 'calc(50% + 3px)',
        width: 'calc(50% - 9px)',
        height: 'calc(50% - 9px)',
        zIndex: win.zIndex,
      };
    } else if (win.snapped === 'left-60') {
      frameStyle = {
        top: 6,
        left: 6,
        width: 'calc(60% - 9px)',
        bottom: 6,
        zIndex: win.zIndex,
      };
    } else if (win.snapped === 'right-40') {
      frameStyle = {
        top: 6,
        left: 'calc(60% + 3px)',
        width: 'calc(40% - 9px)',
        bottom: 6,
        zIndex: win.zIndex,
      };
    } else if (win.snapped === 'left-third') {
      frameStyle = {
        top: 6,
        left: 6,
        width: 'calc(33.333% - 8px)',
        bottom: 6,
        zIndex: win.zIndex,
      };
    } else if (win.snapped === 'center-third') {
      frameStyle = {
        top: 6,
        left: 'calc(33.333% + 2px)',
        width: 'calc(33.334% - 8px)',
        bottom: 6,
        zIndex: win.zIndex,
      };
    } else if (win.snapped === 'right-third') {
      frameStyle = {
        top: 6,
        left: 'calc(66.667% + 2px)',
        width: 'calc(33.333% - 8px)',
        bottom: 6,
        zIndex: win.zIndex,
      };
    } else {
      frameStyle = {
        top: win.y,
        left: win.x,
        width: win.width,
        height: win.height,
        zIndex: win.zIndex,
      };
    }

    const ctrlBtnBase =
      'flex items-center justify-center rounded-xl transition-[transform,background-color,color,box-shadow] duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] active:scale-90';

    return (
      <section
        ref={frameRef}
        role="dialog"
        aria-labelledby={titleId}
        data-app-id={win.appId}
        data-window-id={win.id}
        data-snap-state={win.maximized ? 'maximize' : win.snapped}
        style={frameStyle}
        onPointerDown={() => {
          if (!isFocused) onFocus(win.id);
        }}
        className={`nos-window ${isClosing || isMinimizing ? 'pointer-events-none' : 'pointer-events-auto'} ${isFocused ? 'is-focused' : ''} ${
          isInteracting ? 'is-interacting' : ''
        } ${settings.fluidLighting ? 'is-fluid' : ''}`}
      >
        {/* Expanded Window Titlebar with Minimize / Expand (+ Snap Overlay) / Close */}
        <div
          className={`nos-window-layer nos-no-print relative flex shrink-0 items-center justify-between border-b border-[var(--nos-border)] px-3.5 transition-colors ${
            isMobile ? 'h-12' : 'h-11'
          }`}
          style={{
            zIndex: snapOpen ? 40 : 2,
            background: isFocused ? 'var(--nos-header-bg)' : 'var(--nos-surface-soft)',
          }}
          onDoubleClick={() => {
            if (!isMobile) onToggleMaximize(win.id);
          }}
          onPointerDown={(e) => {
            if (isMobile) return;
            if ((e.target as HTMLElement).closest('button') || (e.target as HTMLElement).closest('[data-snap-popover]')) {
              return;
            }
            setSnapOpen(false);
            onFocus(win.id);
            onStartMove(win, e.clientX, e.clientY);
          }}
        >
          {/* Focused top accent hairline */}
          {isFocused && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-4 top-0 h-[1.5px] rounded-b-full bg-[var(--nos-primary)]/70"
            />
          )}

          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onDoubleClick={(e) => {
                e.stopPropagation();
                onResetBounds(win.id);
              }}
              className="rounded-lg p-0.5 transition-transform duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] hover:scale-105 active:scale-95 focus:outline-none focus:ring-1 focus:ring-[var(--nos-primary)]"
              title="Double-click icon to reset window bounds"
            >
              <AppIconBadge appId={win.appId} size="xs" />
            </button>
            <div className="min-w-0 flex items-center gap-1.5">
              <span id={titleId} className="truncate text-[13px] font-semibold tracking-tight">
                {win.title}
              </span>
              {!isMobile && win.snapped !== 'none' && (
                <span className="hidden whitespace-nowrap text-[11px] font-normal text-[var(--nos-muted)] sm:inline-block">
                  · {SNAP_ZONE_LABELS[win.snapped]}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onOpenApp(win.appId, undefined, { forceNewWindow: true })}
              className={`${ctrlBtnBase} hidden h-8 w-8 text-[var(--nos-muted)] hover:bg-white/10 hover:text-[var(--nos-text)] sm:flex`}
              title="Open new window (Alt+Shift+N)"
              aria-label="Open new window"
            >
              <CopyPlus className="h-3.5 w-3.5" />
            </button>

            {/* Pill-grouped Window Controls Overlay (Minimize / Expand + Layout Popover / Close) */}
            <div
              className="relative flex items-center gap-0.5 rounded-2xl border border-[var(--nos-border)] bg-black/20 p-0.5 backdrop-blur-md"
              onMouseLeave={scheduleSnapClose}
            >
              {!isMobile && (
                <>
                  <button
                    type="button"
                    onClick={() => onMinimize(win.id)}
                    className={`${ctrlBtnBase} h-7.5 w-8 text-[var(--nos-muted)] hover:bg-amber-400/22 hover:text-amber-200 hover:shadow-[0_0_12px_rgba(251,191,36,0.25)]`}
                    title="Minimize"
                    aria-label="Minimize window"
                  >
                    <Minus className="h-3.5 w-3.5 stroke-[2.2]" />
                  </button>

                  <div
                    className="relative flex items-center"
                    onMouseEnter={scheduleSnapOpen}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSnapOpen(false);
                        onToggleMaximize(win.id);
                      }}
                      className={`${ctrlBtnBase} h-7.5 w-8 text-[var(--nos-muted)] hover:bg-[var(--nos-primary)]/25 hover:text-[var(--nos-text)] hover:shadow-[0_0_12px_rgba(var(--nos-glow-rgb),0.28)]`}
                      title={win.maximized ? 'Restore (Alt+↑)' : 'Expand / Maximize (Alt+↑)'}
                      aria-label={win.maximized ? 'Restore window' : 'Maximize window'}
                    >
                      {win.maximized ? (
                        <Minimize2 className="h-3.5 w-3.5 stroke-[2.1]" />
                      ) : (
                        <Maximize2 className="h-3.5 w-3.5 stroke-[2.1]" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSnapOpen((v) => !v);
                      }}
                      className="flex h-7.5 w-4 items-center justify-center rounded-lg text-[var(--nos-muted)] transition-colors hover:bg-white/10 hover:text-[var(--nos-text)]"
                      title="Window Snap Layouts"
                      aria-label="Open window layout overlay"
                      aria-expanded={snapOpen}
                    >
                      <ChevronDown className={`h-3 w-3 transition-transform ${snapOpen ? 'rotate-180' : ''}`} />
                    </button>
                  </div>
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  setSnapOpen(false);
                  onClose(win.id);
                }}
                className={`${ctrlBtnBase} text-[var(--nos-muted)] hover:bg-red-500/85 hover:text-white hover:shadow-[0_0_14px_rgba(248,113,113,0.45)] ${
                  isMobile ? 'h-9 w-10' : 'h-7.5 w-8.5'
                }`}
                title="Close (Alt+W)"
                aria-label="Close window"
              >
                <X className="h-4 w-4 stroke-[2.2]" />
              </button>

              {/* Floating Expand / Snap Layouts Overlay */}
              {!isMobile && snapOpen && (
                <div
                  data-snap-popover="true"
                  onMouseEnter={scheduleSnapOpen}
                  onMouseLeave={scheduleSnapClose}
                  onClick={(e) => e.stopPropagation()}
                  className="nos-glass-strong nos-panel-enter absolute right-0 top-[calc(100%+8px)] z-50 w-64 rounded-2xl border border-[var(--nos-border-strong)] p-2.5 shadow-2xl"
                >
                  <div className="mb-2 flex items-center justify-between px-1">
                    <span className="text-[11px] font-medium text-[var(--nos-muted)]">
                      Window Layout
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSnapOpen(false);
                        onPreviewSnapZone?.(null);
                        onResetBounds(win.id);
                      }}
                      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium text-[var(--nos-muted)] hover:bg-[var(--nos-text)]/10 hover:text-[var(--nos-text)]"
                      title="Center & reset window size"
                    >
                      <RotateCcw className="h-2.5 w-2.5" /> Reset
                    </button>
                  </div>

                  {/* Halves */}
                  <div className="mb-1 px-1 text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[var(--nos-muted)]/80">
                    Split Screen
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onMouseEnter={() => onPreviewSnapZone?.('left')}
                      onMouseLeave={() => onPreviewSnapZone?.(null)}
                      onFocus={() => onPreviewSnapZone?.('left')}
                      onBlur={() => onPreviewSnapZone?.(null)}
                      onClick={() => {
                        setSnapOpen(false);
                        onPreviewSnapZone?.(null);
                        onSnap(win.id, 'left');
                      }}
                      className={`group flex flex-col items-center gap-1 rounded-xl border p-2 transition-colors ${
                        win.snapped === 'left'
                          ? 'border-[var(--nos-primary)] bg-[var(--nos-primary)]/18'
                          : 'border-[var(--nos-border)] bg-[var(--nos-text)]/[0.03] hover:bg-[var(--nos-text)]/[0.08]'
                      }`}
                    >
                      <span className="flex h-6 w-12 gap-0.5 rounded-[4px] border border-[var(--nos-border-strong)] bg-black/20 p-0.5">
                        <span className="h-full w-1/2 rounded-[2px] bg-[var(--nos-primary)]" />
                        <span className="h-full w-1/2 rounded-[2px] bg-[var(--nos-text)]/15" />
                      </span>
                      <span className="text-[10px] font-medium">Left Half</span>
                    </button>
                    <button
                      type="button"
                      onMouseEnter={() => onPreviewSnapZone?.('right')}
                      onMouseLeave={() => onPreviewSnapZone?.(null)}
                      onFocus={() => onPreviewSnapZone?.('right')}
                      onBlur={() => onPreviewSnapZone?.(null)}
                      onClick={() => {
                        setSnapOpen(false);
                        onPreviewSnapZone?.(null);
                        onSnap(win.id, 'right');
                      }}
                      className={`group flex flex-col items-center gap-1 rounded-xl border p-2 transition-colors ${
                        win.snapped === 'right'
                          ? 'border-[var(--nos-primary)] bg-[var(--nos-primary)]/18'
                          : 'border-[var(--nos-border)] bg-[var(--nos-text)]/[0.03] hover:bg-[var(--nos-text)]/[0.08]'
                      }`}
                    >
                      <span className="flex h-6 w-12 gap-0.5 rounded-[4px] border border-[var(--nos-border-strong)] bg-black/20 p-0.5">
                        <span className="h-full w-1/2 rounded-[2px] bg-[var(--nos-text)]/15" />
                        <span className="h-full w-1/2 rounded-[2px] bg-[var(--nos-primary)]" />
                      </span>
                      <span className="text-[10px] font-medium">Right Half</span>
                    </button>
                  </div>

                  {/* Quarters */}
                  <div className="mt-2 mb-1 px-1 text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[var(--nos-muted)]/80">
                    Quarter Grid
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {(
                      [
                        { id: 'top-left', label: 'TL' },
                        { id: 'top-right', label: 'TR' },
                        { id: 'bottom-left', label: 'BL' },
                        { id: 'bottom-right', label: 'BR' },
                      ] as const
                    ).map((q) => (
                      <button
                        key={q.id}
                        type="button"
                        onMouseEnter={() => onPreviewSnapZone?.(q.id)}
                        onMouseLeave={() => onPreviewSnapZone?.(null)}
                        onFocus={() => onPreviewSnapZone?.(q.id)}
                        onBlur={() => onPreviewSnapZone?.(null)}
                        onClick={() => {
                          setSnapOpen(false);
                          onPreviewSnapZone?.(null);
                          onSnap(win.id, q.id);
                        }}
                        title={`Snap ${SNAP_ZONE_LABELS[q.id]}`}
                        aria-label={`Snap ${SNAP_ZONE_LABELS[q.id]}`}
                        className={`flex flex-col items-center gap-1 rounded-lg border p-1.5 transition-colors ${
                          win.snapped === q.id
                            ? 'border-[var(--nos-primary)] bg-[var(--nos-primary)]/18'
                            : 'border-[var(--nos-border)] bg-[var(--nos-card-bg)] hover:bg-[var(--nos-card-hover-bg)]'
                        }`}
                      >
                        <span className="grid h-5 w-7 grid-cols-2 grid-rows-2 gap-0.5 rounded-[3px] border border-[var(--nos-border-strong)] bg-black/20 p-0.5">
                          <span className={q.id === 'top-left' ? 'rounded-[1px] bg-[var(--nos-primary)]' : 'rounded-[1px] bg-[var(--nos-text)]/15'} />
                          <span className={q.id === 'top-right' ? 'rounded-[1px] bg-[var(--nos-primary)]' : 'rounded-[1px] bg-[var(--nos-text)]/15'} />
                          <span className={q.id === 'bottom-left' ? 'rounded-[1px] bg-[var(--nos-primary)]' : 'rounded-[1px] bg-[var(--nos-text)]/15'} />
                          <span className={q.id === 'bottom-right' ? 'rounded-[1px] bg-[var(--nos-primary)]' : 'rounded-[1px] bg-[var(--nos-text)]/15'} />
                        </span>
                        <span className="text-[9px] font-medium text-[var(--nos-muted)]">{q.label}</span>
                      </button>
                    ))}
                  </div>

                  {/* Priority 60/40 Split */}
                  <div className="mt-2 mb-1 px-1 text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[var(--nos-muted)]/80">
                    60 / 40 Priority Split
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'left-60', label: 'Primary 60%' },
                        { id: 'right-40', label: 'Companion 40%' },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onMouseEnter={() => onPreviewSnapZone?.(s.id)}
                        onMouseLeave={() => onPreviewSnapZone?.(null)}
                        onFocus={() => onPreviewSnapZone?.(s.id)}
                        onBlur={() => onPreviewSnapZone?.(null)}
                        onClick={() => {
                          setSnapOpen(false);
                          onPreviewSnapZone?.(null);
                          onSnap(win.id, s.id);
                        }}
                        className={`flex flex-col items-center gap-1 rounded-xl border p-1.5 transition-colors ${
                          win.snapped === s.id
                            ? 'border-[var(--nos-primary)] bg-[var(--nos-primary)]/18'
                            : 'border-[var(--nos-border)] bg-[var(--nos-card-bg)] hover:bg-[var(--nos-card-hover-bg)]'
                        }`}
                      >
                        <span className="grid h-5 w-11 grid-cols-[3fr_2fr] gap-0.5 rounded-[4px] border border-[var(--nos-border-strong)] bg-black/20 p-0.5">
                          <span className={s.id === 'left-60' ? 'rounded-[2px] bg-[var(--nos-primary)]' : 'rounded-[2px] bg-[var(--nos-text)]/15'} />
                          <span className={s.id === 'right-40' ? 'rounded-[2px] bg-[var(--nos-primary)]' : 'rounded-[2px] bg-[var(--nos-text)]/15'} />
                        </span>
                        <span className="text-[9.5px] font-medium text-[var(--nos-muted)]">{s.label}</span>
                      </button>
                    ))}
                  </div>

                  {/* Three Columns (1/3) */}
                  <div className="mt-2 mb-1 px-1 text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[var(--nos-muted)]/80">
                    Three Columns
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'left-third', label: 'Left 1/3' },
                        { id: 'center-third', label: 'Mid 1/3' },
                        { id: 'right-third', label: 'Right 1/3' },
                      ] as const
                    ).map((col) => (
                      <button
                        key={col.id}
                        type="button"
                        onMouseEnter={() => onPreviewSnapZone?.(col.id)}
                        onMouseLeave={() => onPreviewSnapZone?.(null)}
                        onFocus={() => onPreviewSnapZone?.(col.id)}
                        onBlur={() => onPreviewSnapZone?.(null)}
                        onClick={() => {
                          setSnapOpen(false);
                          onPreviewSnapZone?.(null);
                          onSnap(win.id, col.id);
                        }}
                        className={`flex flex-col items-center gap-1 rounded-lg border p-1.5 transition-colors ${
                          win.snapped === col.id
                            ? 'border-[var(--nos-primary)] bg-[var(--nos-primary)]/18'
                            : 'border-[var(--nos-border)] bg-[var(--nos-card-bg)] hover:bg-[var(--nos-card-hover-bg)]'
                        }`}
                      >
                        <span className="grid h-4 w-10 grid-cols-3 gap-0.5 rounded-[3px] border border-[var(--nos-border-strong)] bg-black/20 p-0.5">
                          <span className={col.id === 'left-third' ? 'rounded-[1px] bg-[var(--nos-primary)]' : 'rounded-[1px] bg-[var(--nos-text)]/15'} />
                          <span className={col.id === 'center-third' ? 'rounded-[1px] bg-[var(--nos-primary)]' : 'rounded-[1px] bg-[var(--nos-text)]/15'} />
                          <span className={col.id === 'right-third' ? 'rounded-[1px] bg-[var(--nos-primary)]' : 'rounded-[1px] bg-[var(--nos-text)]/15'} />
                        </span>
                        <span className="text-[9px] font-medium text-[var(--nos-muted)]">{col.label}</span>
                      </button>
                    ))}
                  </div>

                  {/* Fullscreen Maximize / Restore & Tile All */}
                  <div className="mt-2 flex gap-1.5">
                    <button
                      type="button"
                      onMouseEnter={() => {
                        if (!win.maximized) onPreviewSnapZone?.('maximize');
                      }}
                      onMouseLeave={() => onPreviewSnapZone?.(null)}
                      onFocus={() => {
                        if (!win.maximized) onPreviewSnapZone?.('maximize');
                      }}
                      onBlur={() => onPreviewSnapZone?.(null)}
                      onClick={() => {
                        setSnapOpen(false);
                        onPreviewSnapZone?.(null);
                        onToggleMaximize(win.id);
                      }}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--nos-border)] bg-[var(--nos-primary)]/16 py-1.5 text-[11px] font-semibold text-[var(--nos-text)] transition-colors hover:bg-[var(--nos-primary)]/28"
                    >
                      {win.maximized ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                      {win.maximized ? 'Restore' : 'Maximize'}
                    </button>
                    {onTileWindows && (
                      <button
                        type="button"
                        onClick={() => {
                          setSnapOpen(false);
                          onPreviewSnapZone?.(null);
                          onTileWindows();
                        }}
                        title="Tile all visible windows (Alt+Shift+T)"
                        className="rounded-xl border border-[var(--nos-border)] bg-[var(--nos-fill)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--nos-text)] transition-colors hover:bg-[var(--nos-fill-hover)]"
                      >
                        Tile All
                      </button>
                    )}
                  </div>

                  {onMoveToWorkspace && (
                    <div className="mt-2 border-t border-[var(--nos-border)] pt-2">
                      <div className="mb-1 px-0.5 text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[var(--nos-muted)]/80">
                        Workspace
                      </div>
                      <div className="grid grid-cols-4 gap-1">
                        {[1, 2, 3, 4].map((ws) => {
                          const current = (win.workspace ?? 1) === ws;
                          return (
                            <button
                              key={ws}
                              type="button"
                              onClick={() => {
                                setSnapOpen(false);
                                onMoveToWorkspace(win.id, ws);
                              }}
                              className={`font-mono-tabular rounded-lg border py-1 text-[10px] font-semibold transition-colors ${
                                current
                                  ? 'border-[var(--nos-primary)] bg-[var(--nos-primary)]/20 text-[var(--nos-text)]'
                                  : 'border-[var(--nos-border)] bg-[var(--nos-fill)] text-[var(--nos-muted)] hover:text-[var(--nos-text)]'
                              }`}
                            >
                              W{ws}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {onHandoffWindow && (
                    <div className="mt-2 border-t border-[var(--nos-border)] pt-2">
                      <div className="mb-1 flex items-center gap-1 px-0.5 text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[var(--nos-muted)]/80">
                        <Share2 className="h-2.5 w-2.5 text-[var(--nos-primary)]" />
                        Super Device Handoff
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            { id: 'desktop', label: 'Desk' },
                            { id: 'tablet', label: 'Tablet' },
                            { id: 'mobile', label: 'Phone' },
                          ] as Array<{ id: ContinuityTarget; label: string }>
                        ).map((dev) => (
                          <button
                            key={dev.id}
                            type="button"
                            onClick={() => {
                              setSnapOpen(false);
                              onHandoffWindow(win, dev.id);
                            }}
                            className="rounded-lg border border-[var(--nos-border)] bg-[var(--nos-fill)] py-1 text-[10px] font-medium text-[var(--nos-muted)] transition-colors hover:border-[var(--nos-primary)]/50 hover:text-[var(--nos-text)]"
                          >
                            {dev.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Window Body */}
        <div className="nos-window-layer nos-window-body min-h-0 flex-1 overflow-hidden">
          <ErrorBoundary
            appName={def.name}
            windowId={win.id}
            recoveryKey={win.recoveryKey}
            onErrorCaptured={onWindowError}
            onRecover={onWindowRecover}
            onResetBounds={onResetBounds}
            onCloseWindow={onClose}
          >
            <Suspense
              fallback={
                <div className="flex h-full items-center justify-center text-xs text-[var(--nos-muted)]">
                  Loading {def.name}…
                </div>
              }
            >
              <AppComponent
                key={win.recoveryKey}
                windowId={win.id}
                isFocused={isFocused}
                args={win.args}
                user={user}
                settings={settings}
                layoutMode={layoutMode}
                updateSettings={updateSettings}
                openApp={onOpenApp}
                recordRecent={recordRecent}
                notify={notify}
                playSound={playSound}
                onTitleChange={handleTitle}
                onSignOut={onSignOut}
                windowManager={windowManagerBridge}
              />
            </Suspense>
          </ErrorBoundary>
        </div>

        {/* 8-Edge & Corner Resize Handles */}
        {!isMobile && !win.maximized && win.snapped === 'none' && (
          <>
            {RESIZE_HANDLES.map((h) => (
              <div
                key={h.edge}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onFocus(win.id);
                  onStartResize(win, h.edge, e.clientX, e.clientY);
                }}
                className={`nos-resize-handle nos-no-print ${h.className}`}
                style={{ cursor: h.cursor }}
                aria-hidden="true"
              />
            ))}
          </>
        )}
      </section>
    );
  }
);

WindowFrame.displayName = 'WindowFrame';
