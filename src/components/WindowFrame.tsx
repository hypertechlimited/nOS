import React, { Suspense, useCallback } from 'react';
import { Columns2, CopyPlus, Maximize2, Minimize2, Minus, X } from 'lucide-react';
import { APP_MAP } from '../lib/apps';
import type { SoundKind } from '../lib/sound';
import type {
  AppId,
  LayoutMode,
  PublicUser,
  ResizeEdge,
  SnapZone,
  ToastItem,
  UserSettings,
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
  layoutMode: LayoutMode;
  user: PublicUser;
  settings: UserSettings;
  windowManagerBridge?: WindowManagerBridge;
  onFocus: (id: string) => void;
  onStartMove: (win: WindowState, clientX: number, clientY: number) => void;
  onStartResize: (win: WindowState, edge: ResizeEdge, clientX: number, clientY: number) => void;
  onOpenApp: (appId: AppId, args?: WindowLaunchArgs, opts?: { forceNewWindow?: boolean }) => void;
  onSnap: (id: string, side: SnapZone) => void;
  onMinimize: (id: string) => void;
  onToggleMaximize: (id: string) => void;
  onClose: (id: string) => void;
  onResetBounds: (id: string) => void;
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
    layoutMode,
    user,
    settings,
    windowManagerBridge,
    onFocus,
    onStartMove,
    onStartResize,
    onOpenApp,
    onSnap,
    onMinimize,
    onToggleMaximize,
    onClose,
    onResetBounds,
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
        borderRadius: isMobile ? 0 : 12,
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
    } else {
      frameStyle = {
        top: win.y,
        left: win.x,
        width: win.width,
        height: win.height,
        zIndex: win.zIndex,
      };
    }

    return (
      <section
        role="dialog"
        aria-labelledby={titleId}
        data-app-id={win.appId}
        data-window-id={win.id}
        style={frameStyle}
        onPointerDown={() => {
          if (!isFocused) onFocus(win.id);
        }}
        className={`nos-window nos-window-enter ${isFocused ? 'is-focused' : ''} ${
          settings.fluidLighting ? 'is-fluid' : ''
        }`}
      >
        {/* Window Titlebar */}
        <div
          className="nos-window-layer nos-no-print flex h-10 shrink-0 items-center justify-between border-b border-[var(--nos-border)] bg-white/[0.03] px-3"
          onDoubleClick={() => {
            if (!isMobile) onToggleMaximize(win.id);
          }}
          onPointerDown={(e) => {
            if (isMobile) return;
            if ((e.target as HTMLElement).closest('button')) return;
            onFocus(win.id);
            onStartMove(win, e.clientX, e.clientY);
          }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onDoubleClick={(e) => {
                e.stopPropagation();
                onResetBounds(win.id);
              }}
              className="rounded-[6px] focus:outline-none focus:ring-1 focus:ring-[var(--nos-primary)]"
              title="Double-click icon to reset window bounds"
            >
              <AppIconBadge appId={win.appId} size="xs" />
            </button>
            <span id={titleId} className="truncate text-xs font-semibold">
              {win.title}
            </span>
          </div>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => onOpenApp(win.appId, undefined, { forceNewWindow: true })}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--nos-muted)] transition-[transform,background-color,color] duration-150 ease-[var(--nos-ease)] hover:bg-white/10 hover:text-[var(--nos-text)] active:scale-90"
              title="Open new window (Alt+Shift+N)"
            >
              <CopyPlus className="h-3.5 w-3.5" />
            </button>
            {!isMobile && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    onSnap(win.id, win.snapped === 'left' ? 'right' : win.snapped === 'right' ? 'none' : 'left')
                  }
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--nos-muted)] transition-[transform,background-color,color] duration-150 ease-[var(--nos-ease)] hover:bg-white/10 hover:text-[var(--nos-text)] active:scale-90"
                  title="Snap left / right (Alt+←/→)"
                >
                  <Columns2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onMinimize(win.id)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--nos-muted)] transition-[transform,background-color,color] duration-150 ease-[var(--nos-ease)] hover:bg-white/10 hover:text-[var(--nos-text)] active:scale-90"
                  title="Minimize"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onToggleMaximize(win.id)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--nos-muted)] transition-[transform,background-color,color] duration-150 ease-[var(--nos-ease)] hover:bg-white/10 hover:text-[var(--nos-text)] active:scale-90"
                  title={win.maximized ? 'Restore (Alt+↑)' : 'Maximize (Alt+↑)'}
                >
                  {win.maximized ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => onClose(win.id)}
              className={`flex items-center justify-center rounded-lg text-[var(--nos-muted)] transition-[transform,background-color,color] duration-150 ease-[var(--nos-ease)] hover:bg-red-500/25 hover:text-red-200 active:scale-90 ${
                isMobile ? 'h-9 w-9' : 'h-7 w-7'
              }`}
              title="Close (Alt+W)"
            >
              <X className="h-4 w-4" />
            </button>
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
