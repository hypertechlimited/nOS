import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APP_MAP, APP_REGISTRY } from '../lib/apps';
import { playOsSound, type SoundKind } from '../lib/sound';
import { applyWaitingSwUpdate, subscribeSwUpdates, type SwUpdateState } from '../lib/swUpdates';
import {
  clampBoundsToWorkspace,
  clampDraggedPosition,
  clampWorkspaceIndex,
  clearSessionSnapshot,
  compactZOrder,
  computeAutoTileBounds,
  computeResizedBounds,
  computeSnapDetachPosition,
  detectSnapZone,
  loadSessionSnapshot,
  restoreSession,
  saveSessionSnapshot,
} from '../lib/windowManager';
import { nativeKernel } from '../services/kernel';
import type {
  AppId,
  LayoutMode,
  ResizeEdge,
  SnapPreviewZone,
  SnapZone,
  UserSettings,
  WindowHealthEntry,
  WindowLaunchArgs,
  WindowManagerBridge,
  WindowState,
} from '../types/os';

const VALID_APP_IDS = new Set<string>(APP_REGISTRY.map((a) => a.id));

export function getLayoutMode(width?: number): LayoutMode {
  if (typeof window === 'undefined') return 'desktop';
  const w = width ?? window.innerWidth;
  if (w < 768) return 'mobile';
  if (w < 1024) return 'tablet';
  return 'desktop';
}

function measureInitialWorkspace(): { width: number; height: number } {
  if (typeof window === 'undefined') return { width: 1280, height: 600 };
  const vh = window.visualViewport?.height ?? window.innerHeight;
  return {
    width: Math.max(280, Math.round(window.innerWidth)),
    height: Math.max(220, Math.round(vh - 112)),
  };
}

function getAppSizes(appId: AppId) {
  const def = APP_MAP[appId];
  return { defaultSize: def.defaultSize, minSize: def.minSize };
}

interface UseWindowManagerParams {
  userId: string;
  settings: UserSettings;
  workspaceRef: React.RefObject<HTMLDivElement | null>;
  onAppFocused?: (appId: AppId) => void;
  onRecordRecent?: (path: string, appId: AppId) => void;
  onNotify: (message: string, tone?: 'info' | 'success' | 'warning' | 'error', appId?: AppId) => void;
  onAnnounce: (text: string) => void;
}

export function useWindowManager({
  userId,
  settings,
  workspaceRef,
  onAppFocused,
  onRecordRecent,
  onNotify,
  onAnnounce,
}: UseWindowManagerParams) {
  const [workspaceSize, setWorkspaceSize] = useState<{ width: number; height: number }>(measureInitialWorkspace);
  const [layoutMode, setLayoutMode] = useState<LayoutMode>(() => getLayoutMode());

  const initialSession = useMemo(() => {
    const ws = measureInitialWorkspace();
    const isMob = getLayoutMode(ws.width) === 'mobile';
    return restoreSession(loadSessionSnapshot(userId), VALID_APP_IDS, getAppSizes, ws.width, ws.height, isMob);
  }, [userId]);

  const [windows, setWindows] = useState<WindowState[]>(initialSession.windows);
  const [focusedId, setFocusedId] = useState<string | null>(initialSession.focusedId);
  const [activeWorkspace, setActiveWorkspace] = useState<number>(() => {
    const focused = initialSession.windows.find((w) => w.id === initialSession.focusedId);
    return clampWorkspaceIndex(focused?.workspace);
  });
  const [healthMap, setHealthMap] = useState<Record<string, WindowHealthEntry>>({});
  const [longTaskStats, setLongTaskStats] = useState<{ count: number; lastMs: number }>({ count: 0, lastMs: 0 });
  const [swState, setSwState] = useState<SwUpdateState>({ updateReady: false, version: null });
  const [snapPreviewZone, setSnapPreviewZone] = useState<SnapPreviewZone>(null);
  const [interactingWindowId, setInteractingWindowId] = useState<string | null>(null);

  const zCounter = useRef(Math.max(10, initialSession.maxZ));
  const windowsRef = useRef<WindowState[]>(windows);
  const focusedIdRef = useRef<string | null>(focusedId);
  const activeWorkspaceRef = useRef<number>(activeWorkspace);
  const workspaceSizeRef = useRef(workspaceSize);
  const layoutModeRef = useRef<LayoutMode>(layoutMode);
  const prevLayoutRef = useRef<LayoutMode>(layoutMode);
  const snapPreviewRef = useRef<SnapPreviewZone>(null);
  const autoTilingRef = useRef<boolean>(Boolean(settings.autoTilingEnabled));
  const dragRafRef = useRef(0);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{
    winId: string;
    mode: 'move' | 'resize';
    edge?: ResizeEdge;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    detachPending?: boolean;
  } | null>(null);

  useEffect(() => {
    windowsRef.current = windows;
    nativeKernel.updateStatus('windowd', 'running', `${windows.length} window(s) open`);
  }, [windows]);

  useEffect(() => {
    focusedIdRef.current = focusedId;
  }, [focusedId]);

  useEffect(() => {
    activeWorkspaceRef.current = activeWorkspace;
  }, [activeWorkspace]);

  useEffect(() => {
    workspaceSizeRef.current = workspaceSize;
  }, [workspaceSize]);

  useEffect(() => {
    layoutModeRef.current = layoutMode;
  }, [layoutMode]);

  useEffect(() => {
    autoTilingRef.current = Boolean(settings.autoTilingEnabled);
  }, [settings.autoTilingEnabled]);

  const applyAutoTileToList = useCallback((list: WindowState[], ws: number): WindowState[] => {
    if (!autoTilingRef.current || layoutModeRef.current === 'mobile') return list;
    const { width: wsW, height: wsH } = workspaceSizeRef.current;
    const boundsMap = computeAutoTileBounds(list, ws, wsW, wsH);
    if (Object.keys(boundsMap).length === 0) return list;
    return list.map((w) => {
      const b = boundsMap[w.id];
      if (!b) return w;
      return {
        ...w,
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        maximized: false,
        snapped: 'none',
      };
    });
  }, []);

  useEffect(() => {
    if (!settings.autoTilingEnabled || layoutMode === 'mobile') return;
    setWindows((prev) => applyAutoTileToList(prev, activeWorkspaceRef.current));
  }, [settings.autoTilingEnabled, layoutMode, workspaceSize.width, workspaceSize.height, applyAutoTileToList]);

  const playSound = useCallback(
    (kind: SoundKind) => {
      playOsSound(kind, settings);
    },
    [settings]
  );

  // Debounced workspace session persistence per user
  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveSessionSnapshot(userId, windows, focusedId);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [userId, windows, focusedId]);

  // Subscribe to Service Worker version & update availability
  useEffect(() => {
    return subscribeSwUpdates((state) => {
      setSwState(state);
      if (state.updateReady) {
        onAnnounce('A new version of nOS is ready to install.');
        onNotify('A new build of nOS is ready to install.', 'info', 'settings');
      }
    });
  }, [onAnnounce, onNotify]);

  // Lightweight main-thread long-task watchdog
  useEffect(() => {
    if (typeof PerformanceObserver === 'undefined') return;
    let observer: PerformanceObserver | null = null;
    try {
      observer = new PerformanceObserver((list) => {
        const entries = list.getEntries();
        if (!entries.length) return;
        const maxDur = entries.reduce((acc, e) => Math.max(acc, e.duration), 0);
        setLongTaskStats((prev) => ({ count: prev.count + entries.length, lastMs: maxDur }));
        if (maxDur > 350 && focusedIdRef.current) {
          const fid = focusedIdRef.current;
          setHealthMap((prev) => {
            const cur = prev[fid];
            if (cur?.status === 'crashed') return prev;
            return {
              ...prev,
              [fid]: {
                status: 'unresponsive',
                stallCount: (cur?.stallCount || 0) + 1,
                lastStallAt: Date.now(),
              },
            };
          });
          onNotify(`Main thread stall detected (${Math.round(maxDur)} ms). Inspect in Task Manager.`, 'warning', 'taskmgr');
        }
      });
      observer.observe({ entryTypes: ['longtask'] });
    } catch {
      // Browser does not support longtask observer
    }
    return () => observer?.disconnect();
  }, [onNotify]);

  const reconcileWorkspaceGeometry = useCallback((wsW: number, wsH: number) => {
    const nextMode = getLayoutMode(window.innerWidth);
    const prevMode = prevLayoutRef.current;
    prevLayoutRef.current = nextMode;

    setWorkspaceSize({ width: wsW, height: wsH });
    setLayoutMode(nextMode);

    setWindows((prev) => {
      if (prev.length === 0) return prev;
      return prev.map((w) => {
        const registryMin = APP_MAP[w.appId].minSize;
        if (nextMode === 'mobile') {
          const savedRestore =
            prevMode !== 'mobile' && !w.maximized
              ? { x: w.x, y: w.y, width: w.width, height: w.height }
              : w.restoreBounds;
          return {
            ...w,
            minWidth: registryMin.width,
            minHeight: registryMin.height,
            restoreBounds: savedRestore,
            maximized: true,
            snapped: 'none',
          };
        }

        if (prevMode === 'mobile' && w.restoreBounds) {
          const restored = clampBoundsToWorkspace(w.restoreBounds, registryMin, wsW, wsH);
          return {
            ...w,
            ...restored,
            minWidth: registryMin.width,
            minHeight: registryMin.height,
            maximized: false,
            snapped: 'none',
            restoreBounds: undefined,
          };
        }

        const clamped = clampBoundsToWorkspace(
          { x: w.x, y: w.y, width: w.width, height: w.height },
          registryMin,
          wsW,
          wsH
        );
        return {
          ...w,
          ...clamped,
          minWidth: registryMin.width,
          minHeight: registryMin.height,
        };
      });
    });
  }, []);

  // Observe isolated workspace layer + mobile visualViewport keyboard inset
  useEffect(() => {
    const el = workspaceRef.current;
    const syncViewportOffset = () => {
      const vv = window.visualViewport;
      if (vv) {
        const keyboardInset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
        document.documentElement.style.setProperty('--nos-vvh-offset', `${keyboardInset}px`);
      } else {
        document.documentElement.style.setProperty('--nos-vvh-offset', '0px');
      }
    };

    const measure = () => {
      syncViewportOffset();
      const target = workspaceRef.current;
      if (!target) return;
      const rect = target.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        reconcileWorkspaceGeometry(Math.round(rect.width), Math.round(rect.height));
      }
    };

    syncViewportOffset();
    measure();

    const ro = typeof ResizeObserver !== 'undefined' && el ? new ResizeObserver(measure) : null;
    if (ro && el) ro.observe(el);

    window.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('scroll', syncViewportOffset);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('scroll', syncViewportOffset);
      document.documentElement.style.setProperty('--nos-vvh-offset', '0px');
    };
  }, [reconcileWorkspaceGeometry, workspaceRef]);

  const allocateZ = useCallback((list: WindowState[]): { list: WindowState[]; z: number } => {
    const compacted = compactZOrder(list);
    const next = Math.max(zCounter.current, compacted.nextZ) + 1;
    zCounter.current = next;
    return { list: compacted.windows, z: next };
  }, []);

  const focusWindow = useCallback(
    (id: string) => {
      const current = windowsRef.current;
      const target = current.find((w) => w.id === id);
      if (!target) return;
      const targetWs = clampWorkspaceIndex(target.workspace);
      if (targetWs !== activeWorkspaceRef.current) {
        setActiveWorkspace(targetWs);
      }
      const { list, z } = allocateZ(current);
      const now = Date.now();
      const updated = list.map((w) =>
        w.id === id ? { ...w, zIndex: z, minimized: false, lastFocusedAt: now } : w
      );
      setFocusedId(id);
      setWindows(applyAutoTileToList(updated, targetWs));
      onAppFocused?.(target.appId);
      setHealthMap((prev) => {
        const entry = prev[id];
        if (!entry || entry.status !== 'unresponsive') return prev;
        return { ...prev, [id]: { ...entry, status: 'nominal' } };
      });
    },
    [allocateZ, applyAutoTileToList, onAppFocused]
  );

  const switchWorkspace = useCallback(
    (ws: number) => {
      const nextWs = clampWorkspaceIndex(ws);
      setActiveWorkspace(nextWs);
      const top = windowsRef.current
        .filter((w) => !w.minimized && clampWorkspaceIndex(w.workspace) === nextWs)
        .sort((a, b) => b.zIndex - a.zIndex)[0];
      setFocusedId(top?.id || null);
      if (autoTilingRef.current) {
        setWindows((prev) => applyAutoTileToList(prev, nextWs));
      }
      onAnnounce(`Switched to Workspace ${nextWs}`);
    },
    [applyAutoTileToList, onAnnounce]
  );

  const moveWindowToWorkspace = useCallback(
    (id: string, targetWs: number, opts?: { follow?: boolean }) => {
      const nextWs = clampWorkspaceIndex(targetWs);
      const current = windowsRef.current;
      const target = current.find((w) => w.id === id);
      if (!target) return;
      const oldWs = clampWorkspaceIndex(target.workspace);
      if (oldWs === nextWs) return;

      let nextList = current.map((w) => (w.id === id ? { ...w, workspace: nextWs } : w));
      if (autoTilingRef.current) {
        nextList = applyAutoTileToList(nextList, oldWs);
        nextList = applyAutoTileToList(nextList, nextWs);
      }
      setWindows(nextList);

      if (opts?.follow) {
        setActiveWorkspace(nextWs);
        setFocusedId(id);
      } else if (focusedIdRef.current === id) {
        const remainingTop = nextList
          .filter((w) => !w.minimized && clampWorkspaceIndex(w.workspace) === activeWorkspaceRef.current)
          .sort((a, b) => b.zIndex - a.zIndex)[0];
        setFocusedId(remainingTop?.id || null);
      }
      onNotify(`Moved ${target.title} to Workspace ${nextWs}.`, 'info');
    },
    [applyAutoTileToList, onNotify]
  );

  const openApp = useCallback(
    (appId: AppId, args?: WindowLaunchArgs, opts?: { forceNewWindow?: boolean }) => {
      const def = APP_MAP[appId];
      if (!def) return;
      playSound('open');
      onAppFocused?.(appId);

      if (args?.path) {
        onRecordRecent?.(args.path, appId);
      }

      const current = windowsRef.current;
      const curWs = activeWorkspaceRef.current;
      const shouldReuse = !opts?.forceNewWindow && (!args?.path || appId === 'textpad');
      if (shouldReuse) {
        const existing =
          current
            .filter((w) => w.appId === appId && clampWorkspaceIndex(w.workspace) === curWs)
            .sort((a, b) => b.zIndex - a.zIndex)[0] ??
          current
            .filter((w) => w.appId === appId)
            .sort((a, b) => b.zIndex - a.zIndex)[0];
        if (existing) {
          const targetWs = clampWorkspaceIndex(existing.workspace);
          if (targetWs !== curWs) setActiveWorkspace(targetWs);
          const { list, z } = allocateZ(current);
          const now = Date.now();
          const updated = list.map((w) =>
            w.id === existing.id
              ? { ...w, minimized: false, zIndex: z, lastFocusedAt: now, args: args ? { ...args } : w.args }
              : w
          );
          setFocusedId(existing.id);
          setWindows(applyAutoTileToList(updated, targetWs));
          onAnnounce(`Focused ${existing.title}`);
          return;
        }
      }

      const { width: wsW, height: wsH } = workspaceSizeRef.current;
      const { list, z } = allocateZ(current);
      const sameCount = list.filter((w) => w.appId === appId).length;
      const offset = (list.length % 7) * 24;
      const availW = Math.max(240, wsW - 24);
      const availH = Math.max(180, wsH - 16);
      const width = Math.min(def.defaultSize.width, availW);
      const height = Math.min(def.defaultSize.height, availH);
      const rawBounds = {
        x: (wsW - width) / 2 + offset - 48,
        y: (wsH - height) / 2 + offset - 24,
        width,
        height,
      };
      const clamped = clampBoundsToWorkspace(rawBounds, def.minSize, wsW, wsH);
      const now = Date.now();
      const fresh: WindowState = {
        id: `${appId}-${now}-${Math.random().toString(36).slice(2, 5)}`,
        appId,
        title: sameCount > 0 ? `${def.name} (${sameCount + 1})` : def.name,
        ...clamped,
        minWidth: def.minSize.width,
        minHeight: def.minSize.height,
        restoreBounds: clamped,
        zIndex: z,
        minimized: false,
        maximized: layoutMode === 'mobile' || (wsW < 640 && def.defaultSize.width >= wsW - 24),
        snapped: 'none',
        workspace: curWs,
        openedAt: now,
        lastFocusedAt: now,
        crashCount: 0,
        recoveryKey: 0,
        args,
      };

      setFocusedId(fresh.id);
      setWindows(applyAutoTileToList([...list, fresh], curWs));
      onAnnounce(`Opened ${fresh.title}`);
    },
    [allocateZ, applyAutoTileToList, layoutMode, onAnnounce, onAppFocused, onRecordRecent, playSound]
  );

  const closeWindow = useCallback(
    (id: string) => {
      playSound('close');
      const current = windowsRef.current;
      const closing = current.find((w) => w.id === id);
      const closingWs = clampWorkspaceIndex(closing?.workspace);
      const next = applyAutoTileToList(
        current.filter((w) => w.id !== id),
        closingWs
      );
      setWindows(next);
      setHealthMap((prev) => {
        if (!prev[id]) return prev;
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      if (focusedIdRef.current === id) {
        const top = next
          .filter((w) => !w.minimized && clampWorkspaceIndex(w.workspace) === activeWorkspaceRef.current)
          .sort((a, b) => b.zIndex - a.zIndex)[0];
        setFocusedId(top?.id || null);
      }
      if (closing) onAnnounce(`Closed ${closing.title}`);
    },
    [applyAutoTileToList, onAnnounce, playSound]
  );

  const closeAllOfApp = useCallback(
    (appId: AppId) => {
      playSound('close');
      const current = windowsRef.current;
      const removedIds = new Set(current.filter((w) => w.appId === appId).map((w) => w.id));
      const next = applyAutoTileToList(
        current.filter((w) => w.appId !== appId),
        activeWorkspaceRef.current
      );
      setWindows(next);
      setHealthMap((prev) => {
        const copy = { ...prev };
        for (const id of removedIds) delete copy[id];
        return copy;
      });
      if (focusedIdRef.current && removedIds.has(focusedIdRef.current)) {
        const top = next
          .filter((w) => !w.minimized && clampWorkspaceIndex(w.workspace) === activeWorkspaceRef.current)
          .sort((a, b) => b.zIndex - a.zIndex)[0];
        setFocusedId(top?.id || null);
      }
      onAnnounce(`Closed all ${APP_MAP[appId]?.name || appId} windows`);
    },
    [applyAutoTileToList, onAnnounce, playSound]
  );

  const minimizeWindow = useCallback(
    (id: string) => {
      playSound('click');
      const current = windowsRef.current;
      const target = current.find((w) => w.id === id);
      const targetWs = clampWorkspaceIndex(target?.workspace);
      const next = applyAutoTileToList(
        current.map((w) => (w.id === id ? { ...w, minimized: true } : w)),
        targetWs
      );
      setWindows(next);
      if (focusedIdRef.current === id) {
        const top = next
          .filter((w) => !w.minimized && clampWorkspaceIndex(w.workspace) === activeWorkspaceRef.current)
          .sort((a, b) => b.zIndex - a.zIndex)[0];
        setFocusedId(top?.id || null);
      }
      if (target) onAnnounce(`Minimized ${target.title}`);
    },
    [applyAutoTileToList, onAnnounce, playSound]
  );

  const toggleMaximize = useCallback(
    (id: string) => {
      playSound('click');
      const { width: wsW, height: wsH } = workspaceSizeRef.current;
      const { list, z } = allocateZ(windowsRef.current);
      const now = Date.now();
      setWindows(
        list.map((w) => {
          if (w.id !== id) return w;
          const registryMin = APP_MAP[w.appId].minSize;
          if (!w.maximized) {
            const save = w.snapped === 'none' ? { x: w.x, y: w.y, width: w.width, height: w.height } : w.restoreBounds;
            return { ...w, maximized: true, snapped: 'none', restoreBounds: save, zIndex: z, lastFocusedAt: now };
          }
          const restored = w.restoreBounds
            ? clampBoundsToWorkspace(w.restoreBounds, registryMin, wsW, wsH)
            : clampBoundsToWorkspace({ x: w.x, y: w.y, width: w.width, height: w.height }, registryMin, wsW, wsH);
          return { ...w, ...restored, maximized: false, snapped: 'none', zIndex: z, lastFocusedAt: now };
        })
      );
      setFocusedId(id);
    },
    [allocateZ, playSound]
  );

  const snapWindow = useCallback(
    (id: string, side: SnapZone) => {
      playSound('click');
      const { list, z } = allocateZ(windowsRef.current);
      const now = Date.now();
      setWindows(
        list.map((w) => {
          if (w.id !== id) return w;
          const save =
            !w.maximized && w.snapped === 'none'
              ? { x: w.x, y: w.y, width: w.width, height: w.height }
              : w.restoreBounds;
          return { ...w, snapped: side, maximized: false, restoreBounds: save, zIndex: z, lastFocusedAt: now };
        })
      );
      setFocusedId(id);
    },
    [allocateZ, playSound]
  );

  const resetWindowBounds = useCallback(
    (id: string) => {
      const { width: wsW, height: wsH } = workspaceSizeRef.current;
      const { list, z } = allocateZ(windowsRef.current);
      const now = Date.now();
      setWindows(
        list.map((w) => {
          if (w.id !== id) return w;
          const def = APP_MAP[w.appId];
          const wSize = Math.min(def.defaultSize.width, Math.max(240, wsW - 24));
          const hSize = Math.min(def.defaultSize.height, Math.max(180, wsH - 16));
          const centered = clampBoundsToWorkspace(
            { x: (wsW - wSize) / 2, y: (wsH - hSize) / 2, width: wSize, height: hSize },
            def.minSize,
            wsW,
            wsH
          );
          return {
            ...w,
            ...centered,
            minWidth: def.minSize.width,
            minHeight: def.minSize.height,
            restoreBounds: centered,
            minimized: false,
            maximized: layoutMode === 'mobile',
            snapped: 'none',
            zIndex: z,
            lastFocusedAt: now,
          };
        })
      );
      setFocusedId(id);
      onAnnounce('Window bounds reset to center.');
    },
    [allocateZ, layoutMode, onAnnounce]
  );

  const resetAllBounds = useCallback(() => {
    const { width: wsW, height: wsH } = workspaceSizeRef.current;
    setWindows((prev) =>
      prev.map((w, idx) => {
        const def = APP_MAP[w.appId];
        const wSize = Math.min(def.defaultSize.width, Math.max(240, wsW - 32));
        const hSize = Math.min(def.defaultSize.height, Math.max(180, wsH - 24));
        const placed = clampBoundsToWorkspace(
          { x: 24 + (idx % 7) * 28, y: 16 + (idx % 7) * 24, width: wSize, height: hSize },
          def.minSize,
          wsW,
          wsH
        );
        return {
          ...w,
          ...placed,
          minWidth: def.minSize.width,
          minHeight: def.minSize.height,
          restoreBounds: placed,
          maximized: layoutMode === 'mobile',
          snapped: 'none',
          minimized: false,
          zIndex: 10 + idx,
        };
      })
    );
    zCounter.current = 10 + windowsRef.current.length;
    onAnnounce('Reset all window bounds.');
  }, [layoutMode, onAnnounce]);

  const restartWindow = useCallback((id: string) => {
    setWindows((prev) => prev.map((w) => (w.id === id ? { ...w, recoveryKey: w.recoveryKey + 1 } : w)));
    setHealthMap((prev) => ({
      ...prev,
      [id]: { status: 'nominal', stallCount: 0 },
    }));
  }, []);

  const handleWindowError = useCallback(
    (windowId: string, message: string) => {
      const crashedWin = windowsRef.current.find((w) => w.id === windowId);
      setWindows((prev) => prev.map((w) => (w.id === windowId ? { ...w, crashCount: w.crashCount + 1 } : w)));
      setHealthMap((prev) => ({
        ...prev,
        [windowId]: {
          status: 'crashed',
          lastError: message,
          lastErrorAt: Date.now(),
          stallCount: prev[windowId]?.stallCount || 0,
          lastStallAt: prev[windowId]?.lastStallAt,
        },
      }));
      onAnnounce('An application window encountered an error and was isolated.');
      onNotify(`${crashedWin?.title || 'Window'} isolated after error: ${message}`, 'error', 'taskmgr');
    },
    [onAnnounce, onNotify]
  );

  const handleWindowRecover = useCallback((windowId: string) => {
    setHealthMap((prev) => ({
      ...prev,
      [windowId]: { status: 'nominal', stallCount: 0 },
    }));
  }, []);

  const clearSavedSession = useCallback(() => {
    clearSessionSnapshot(userId);
  }, [userId]);

  const tileVisibleWindows = useCallback(() => {
    const { width: wsW, height: wsH } = workspaceSizeRef.current;
    const ws = activeWorkspaceRef.current;
    setWindows((prev) => {
      const boundsMap = computeAutoTileBounds(prev, ws, wsW, wsH);
      if (Object.keys(boundsMap).length === 0) return prev;
      return prev.map((w) => {
        const b = boundsMap[w.id];
        return b ? { ...w, ...b, maximized: false, snapped: 'none' } : w;
      });
    });
    onNotify(`Tiled visible windows on Workspace ${ws}.`, 'info');
  }, [onNotify]);

  const cascadeAllWindows = useCallback(() => {
    resetAllBounds();
    onNotify('Cascaded all open windows.', 'info');
  }, [onNotify, resetAllBounds]);

  const setTitle = useCallback((id: string, title: string) => {
    setWindows((prev) => prev.map((w) => (w.id === id ? { ...w, title } : w)));
  }, []);

  const handleStartMove = useCallback((win: WindowState, clientX: number, clientY: number) => {
    const isSnappedOrMax = win.maximized || win.snapped !== 'none';
    setInteractingWindowId(win.id);
    dragRef.current = {
      winId: win.id,
      mode: 'move',
      startX: clientX,
      startY: clientY,
      origX: win.x,
      origY: win.y,
      origW: win.restoreBounds?.width ?? win.width,
      origH: win.restoreBounds?.height ?? win.height,
      detachPending: isSnappedOrMax,
    };
  }, []);

  const handleStartResize = useCallback(
    (win: WindowState, edge: ResizeEdge, clientX: number, clientY: number) => {
      setInteractingWindowId(win.id);
      dragRef.current = {
        winId: win.id,
        mode: 'resize',
        edge,
        startX: clientX,
        startY: clientY,
        origX: win.x,
        origY: win.y,
        origW: win.width,
        origH: win.height,
      };
    },
    []
  );

  // rAF-throttled drag, edge-snap preview & 8-edge resize handler
  useEffect(() => {
    const updateSnapPreview = (zone: SnapPreviewZone) => {
      if (snapPreviewRef.current !== zone) {
        snapPreviewRef.current = zone;
        setSnapPreviewZone(zone);
      }
    };

    const flushDrag = () => {
      dragRafRef.current = 0;
      const drag = dragRef.current;
      const pt = lastPointerRef.current;
      if (!drag || !pt) return;
      const dx = pt.x - drag.startX;
      const dy = pt.y - drag.startY;
      const { width: wsW, height: wsH } = workspaceSizeRef.current;

      if (drag.mode === 'move') {
        if (drag.detachPending) {
          if (Math.hypot(dx, dy) < 6) {
            return;
          }
          const wsEl = workspaceRef.current;
          const wsRect = wsEl?.getBoundingClientRect();
          const localX = wsRect ? pt.x - wsRect.left : pt.x;
          const localY = wsRect ? pt.y - wsRect.top : pt.y;
          const detached = computeSnapDetachPosition(localX, localY, drag.origW, drag.origH, wsW, wsH);
          drag.detachPending = false;
          drag.startX = pt.x;
          drag.startY = pt.y;
          drag.origX = detached.x;
          drag.origY = detached.y;
          setWindows((prev) =>
            prev.map((w) => {
              if (w.id !== drag.winId) return w;
              return {
                ...w,
                x: detached.x,
                y: detached.y,
                width: drag.origW,
                height: drag.origH,
                maximized: false,
                snapped: 'none',
              };
            })
          );
        } else {
          setWindows((prev) =>
            prev.map((w) => {
              if (w.id !== drag.winId) return w;
              const pos = clampDraggedPosition(drag.origX + dx, drag.origY + dy, w.width, w.height, wsW, wsH);
              return { ...w, x: pos.x, y: pos.y, snapped: 'none' };
            })
          );
        }

        if (layoutModeRef.current !== 'mobile') {
          const wsEl = workspaceRef.current;
          const wsRect = wsEl?.getBoundingClientRect();
          if (wsRect) {
            const localX = pt.x - wsRect.left;
            const localY = pt.y - wsRect.top;
            const zone = detectSnapZone(localX, localY, wsW, wsH);
            updateSnapPreview(zone);
          }
        } else {
          updateSnapPreview(null);
        }
        return;
      }

      setWindows((prev) =>
        prev.map((w) => {
          if (w.id !== drag.winId) return w;
          const registryMin = APP_MAP[w.appId].minSize;
          const next = computeResizedBounds(
            { x: drag.origX, y: drag.origY, width: drag.origW, height: drag.origH },
            drag.edge || 'se',
            dx,
            dy,
            registryMin,
            wsW,
            wsH
          );
          return { ...w, ...next, restoreBounds: next };
        })
      );
    };

    const onMove = (e: PointerEvent) => {
      if (!dragRef.current) return;
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      if (!dragRafRef.current) {
        dragRafRef.current = requestAnimationFrame(flushDrag);
      }
    };

    const finishDrag = (commitSnap: boolean) => {
      if (dragRafRef.current) {
        cancelAnimationFrame(dragRafRef.current);
        flushDrag();
      }
      const activeDrag = dragRef.current;
      const zone = snapPreviewRef.current;
      dragRef.current = null;
      lastPointerRef.current = null;
      setInteractingWindowId(null);
      updateSnapPreview(null);

      if (commitSnap && activeDrag && activeDrag.mode === 'move' && zone && layoutModeRef.current !== 'mobile') {
        if (zone === 'maximize') {
          const target = windowsRef.current.find((w) => w.id === activeDrag.winId);
          if (target && !target.maximized) {
            toggleMaximize(activeDrag.winId);
          }
        } else {
          snapWindow(activeDrag.winId, zone);
        }
      }
    };

    const onUp = () => finishDrag(true);
    const onCancel = () => finishDrag(false);

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    return () => {
      if (dragRafRef.current) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = 0;
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
  }, [snapWindow, toggleMaximize, workspaceRef]);

  const windowManagerBridge: WindowManagerBridge = useMemo(
    () => ({
      windows,
      focusedId,
      activeWorkspace,
      healthMap,
      workspaceSize,
      longTaskCount: longTaskStats.count,
      lastLongTaskMs: longTaskStats.lastMs,
      swUpdateReady: swState.updateReady,
      swVersion: swState.version,
      focusWindow,
      switchWorkspace,
      closeWindow,
      restartWindow,
      resetWindowBounds,
      resetAllBounds,
      clearSavedSession,
      applySwUpdate: applyWaitingSwUpdate,
    }),
    [
      windows,
      focusedId,
      activeWorkspace,
      healthMap,
      workspaceSize,
      longTaskStats,
      swState,
      focusWindow,
      switchWorkspace,
      closeWindow,
      restartWindow,
      resetWindowBounds,
      resetAllBounds,
      clearSavedSession,
    ]
  );

  const focusedWindow = useMemo(() => windows.find((w) => w.id === focusedId) || null, [windows, focusedId]);

  return {
    windows,
    windowsRef,
    focusedId,
    focusedWindow,
    activeWorkspace,
    healthMap,
    workspaceSize,
    layoutMode,
    swState,
    snapPreviewZone,
    interactingWindowId,
    windowManagerBridge,
    openApp,
    focusWindow,
    switchWorkspace,
    moveWindowToWorkspace,
    closeWindow,
    closeAllOfApp,
    minimizeWindow,
    toggleMaximize,
    snapWindow,
    resetWindowBounds,
    resetAllBounds,
    restartWindow,
    handleWindowError,
    handleWindowRecover,
    tileVisibleWindows,
    cascadeAllWindows,
    setTitle,
    handleStartMove,
    handleStartResize,
  };
}
