import {
  CURRENT_SETTINGS_VERSION,
  DEFAULT_AVATAR,
  DEFAULT_LOCALE,
  DEFAULT_SETTINGS,
  type AppId,
  type ResizeEdge,
  type UserSettings,
  type WindowBounds,
  type WindowLaunchArgs,
  type WindowState,
} from '../types/os.ts';

export const WORKSPACE_EDGE_PAD = 6;
export const WINDOW_TITLEBAR_H = 40;
export const Z_COMPACT_THRESHOLD = 500;
const SESSION_SCHEMA_VERSION = 1;

export interface Size {
  width: number;
  height: number;
}

export interface SerializedWindow {
  id: string;
  appId: AppId;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  restoreBounds?: WindowBounds;
  zIndex: number;
  minimized: boolean;
  maximized: boolean;
  snapped: 'none' | 'left' | 'right';
  openedAt: number;
  lastFocusedAt: number;
  args?: WindowLaunchArgs;
}

export interface WorkspaceSessionSnapshot {
  version: number;
  savedAt: number;
  focusedId: string | null;
  windows: SerializedWindow[];
}

/**
 * Pure non-mutating bounds clamping strictly inside the isolated workspace
 * where local coordinate (0, 0) begins immediately below the top bar.
 */
export function clampBoundsToWorkspace(
  bounds: WindowBounds,
  minSize: Size,
  workspaceW: number,
  workspaceH: number
): WindowBounds {
  const safeW = Math.max(260, workspaceW);
  const safeH = Math.max(200, workspaceH);
  const maxW = Math.max(240, safeW - WORKSPACE_EDGE_PAD * 2);
  const maxH = Math.max(180, safeH - WORKSPACE_EDGE_PAD * 2);

  const effMinW = Math.min(minSize.width, maxW);
  const effMinH = Math.min(minSize.height, maxH);

  const width = Math.round(Math.min(Math.max(bounds.width, effMinW), maxW));
  const height = Math.round(Math.min(Math.max(bounds.height, effMinH), maxH));

  const minX = WORKSPACE_EDGE_PAD;
  const maxX = Math.max(WORKSPACE_EDGE_PAD, safeW - width - WORKSPACE_EDGE_PAD);
  const minY = WORKSPACE_EDGE_PAD;
  const maxY = Math.max(WORKSPACE_EDGE_PAD, safeH - height - WORKSPACE_EDGE_PAD);

  const x = Math.round(Math.max(minX, Math.min(bounds.x, maxX)));
  const y = Math.round(Math.max(minY, Math.min(bounds.y, maxY)));

  return { x, y, width, height };
}

/**
 * Clamps a drag position strictly keeping the titlebar fully reachable inside
 * the workspace on all four edges (never negative y, never lost horizontally).
 */
export function clampDraggedPosition(
  rawX: number,
  rawY: number,
  width: number,
  height: number,
  workspaceW: number,
  workspaceH: number
): { x: number; y: number } {
  const safeW = Math.max(260, workspaceW);
  const safeH = Math.max(200, workspaceH);
  const minVisibleX = Math.min(180, width);
  const minX = -(width - minVisibleX);
  const maxX = Math.max(0, safeW - minVisibleX);
  const maxY = Math.max(0, safeH - Math.min(WINDOW_TITLEBAR_H, height));

  return {
    x: Math.round(Math.max(minX, Math.min(rawX, maxX))),
    y: Math.round(Math.max(0, Math.min(rawY, maxY))),
  };
}

/**
 * Computes new bounds for an 8-edge/corner resize drag while anchoring the
 * opposite edge cleanly and respecting both minSize and workspace boundaries.
 */
export function computeResizedBounds(
  orig: WindowBounds,
  edge: ResizeEdge,
  dx: number,
  dy: number,
  minSize: Size,
  workspaceW: number,
  workspaceH: number
): WindowBounds {
  const safeW = Math.max(260, workspaceW);
  const safeH = Math.max(200, workspaceH);
  const effMinW = Math.min(minSize.width, Math.max(240, safeW - WORKSPACE_EDGE_PAD * 2));
  const effMinH = Math.min(minSize.height, Math.max(180, safeH - WORKSPACE_EDGE_PAD * 2));

  let left = orig.x;
  let top = orig.y;
  let right = orig.x + orig.width;
  let bottom = orig.y + orig.height;

  if (edge.includes('w')) {
    left = Math.max(0, Math.min(orig.x + dx, right - effMinW));
  }
  if (edge.includes('e')) {
    right = Math.min(safeW, Math.max(orig.x + orig.width + dx, left + effMinW));
  }
  if (edge.includes('n')) {
    top = Math.max(0, Math.min(orig.y + dy, bottom - effMinH));
  }
  if (edge.includes('s')) {
    bottom = Math.min(safeH, Math.max(orig.y + orig.height + dy, top + effMinH));
  }

  return {
    x: Math.round(left),
    y: Math.round(top),
    width: Math.round(right - left),
    height: Math.round(bottom - top),
  };
}

/**
 * Computes how many desktop shortcut rows fit vertically in the workspace
 * so icons automatically reflow into columns on short viewports.
 */
export function computeDesktopIconRows(
  workspaceH: number,
  rowHeight = 92,
  verticalPadding = 24
): number {
  const usable = Math.max(rowHeight, workspaceH - verticalPadding);
  return Math.max(1, Math.floor(usable / rowHeight));
}

/**
 * Compacts monotonically increasing z-indices so stacking order stays bounded.
 */
export function compactZOrder(windows: WindowState[]): { windows: WindowState[]; nextZ: number } {
  const maxZ = windows.reduce((acc, w) => Math.max(acc, w.zIndex), 10);
  if (maxZ < Z_COMPACT_THRESHOLD) {
    return { windows, nextZ: maxZ };
  }
  const ordered = windows.slice().sort((a, b) => a.zIndex - b.zIndex);
  const rank = new Map<string, number>();
  ordered.forEach((w, idx) => rank.set(w.id, 10 + idx));
  return {
    windows: windows.map((w) => ({ ...w, zIndex: rank.get(w.id) ?? 10 })),
    nextZ: 10 + ordered.length,
  };
}

/**
 * Returns window IDs sorted by Most Recently Used order (most recent first).
 */
export function getMruWindowIds(windows: WindowState[]): string[] {
  return windows
    .slice()
    .sort((a, b) => {
      if (b.lastFocusedAt !== a.lastFocusedAt) return b.lastFocusedAt - a.lastFocusedAt;
      return b.zIndex - a.zIndex;
    })
    .map((w) => w.id);
}

/**
 * Migrates legacy saved user settings to CURRENT_SETTINGS_VERSION, automatically
 * upgrading older default wallpaper accounts to the nOS orbital vector theme.
 */
export function migrateUserSettings(raw: Partial<UserSettings> | null | undefined): {
  settings: UserSettings;
  migrated: boolean;
} {
  const input = raw || {};
  const savedVersion = typeof input.settingsVersion === 'number' ? input.settingsVersion : 1;
  const needsMigration = savedVersion < CURRENT_SETTINGS_VERSION;

  const merged: UserSettings = {
    ...DEFAULT_SETTINGS,
    ...input,
    avatar: {
      ...DEFAULT_AVATAR,
      ...(input.avatar || {}),
    },
    locale: {
      ...DEFAULT_LOCALE,
      ...(input.locale || {}),
      worldClocks: Array.isArray(input.locale?.worldClocks)
        ? input.locale.worldClocks
        : DEFAULT_LOCALE.worldClocks,
    },
    settingsVersion: CURRENT_SETTINGS_VERSION,
  };

  if (needsMigration) {
    if (savedVersion < 2) {
      merged.wallpaper = DEFAULT_SETTINGS.wallpaper;
    }
    const nextPins = merged.pinnedApps.slice();
    if (!nextPins.includes('taskmgr')) {
      const settingsIdx = nextPins.indexOf('settings');
      if (settingsIdx >= 0) nextPins.splice(settingsIdx, 0, 'taskmgr');
      else nextPins.push('taskmgr');
    }
    if (!nextPins.includes('video')) {
      const calcIdx = nextPins.indexOf('calculator');
      if (calcIdx >= 0) nextPins.splice(calcIdx, 0, 'video');
      else nextPins.push('video');
    }
    merged.pinnedApps = nextPins;
  }

  return { settings: merged, migrated: needsMigration };
}

export function serializeSession(windows: WindowState[], focusedId: string | null): WorkspaceSessionSnapshot {
  return {
    version: SESSION_SCHEMA_VERSION,
    savedAt: Date.now(),
    focusedId,
    windows: windows.map((w) => ({
      id: w.id,
      appId: w.appId,
      title: w.title,
      x: w.x,
      y: w.y,
      width: w.width,
      height: w.height,
      restoreBounds: w.restoreBounds,
      zIndex: w.zIndex,
      minimized: w.minimized,
      maximized: w.maximized,
      snapped: w.snapped,
      openedAt: w.openedAt,
      lastFocusedAt: w.lastFocusedAt,
      args: w.args,
    })),
  };
}

export function restoreSession(
  raw: unknown,
  validAppIds: Set<string>,
  getAppSizes: (appId: AppId) => { defaultSize: Size; minSize: Size },
  workspaceW: number,
  workspaceH: number,
  isMobile: boolean
): { windows: WindowState[]; focusedId: string | null; maxZ: number } {
  if (!raw || typeof raw !== 'object') {
    return { windows: [], focusedId: null, maxZ: 10 };
  }
  const snap = raw as Partial<WorkspaceSessionSnapshot>;
  if (snap.version !== SESSION_SCHEMA_VERSION || !Array.isArray(snap.windows)) {
    return { windows: [], focusedId: null, maxZ: 10 };
  }

  const now = Date.now();
  const seen = new Set<string>();
  const restored: WindowState[] = [];

  for (const item of snap.windows.slice(0, 16)) {
    if (!item || typeof item !== 'object') continue;
    if (typeof item.id !== 'string' || seen.has(item.id)) continue;
    if (typeof item.appId !== 'string' || !validAppIds.has(item.appId)) continue;
    seen.add(item.id);

    const appId = item.appId as AppId;
    const { defaultSize, minSize } = getAppSizes(appId);
    const rawBounds: WindowBounds = {
      x: typeof item.x === 'number' && Number.isFinite(item.x) ? item.x : 40,
      y: typeof item.y === 'number' && Number.isFinite(item.y) ? item.y : 20,
      width: typeof item.width === 'number' && Number.isFinite(item.width) ? item.width : defaultSize.width,
      height: typeof item.height === 'number' && Number.isFinite(item.height) ? item.height : defaultSize.height,
    };
    const clamped = clampBoundsToWorkspace(rawBounds, minSize, workspaceW, workspaceH);
    const safeRestore = item.restoreBounds
      ? clampBoundsToWorkspace(item.restoreBounds, minSize, workspaceW, workspaceH)
      : undefined;

    restored.push({
      id: item.id,
      appId,
      title: typeof item.title === 'string' && item.title.trim() ? item.title : appId,
      x: clamped.x,
      y: clamped.y,
      width: clamped.width,
      height: clamped.height,
      minWidth: minSize.width,
      minHeight: minSize.height,
      restoreBounds: safeRestore ?? (isMobile && !item.maximized ? clamped : undefined),
      zIndex: typeof item.zIndex === 'number' && Number.isFinite(item.zIndex) ? item.zIndex : 10 + restored.length,
      minimized: Boolean(item.minimized),
      maximized: isMobile ? true : Boolean(item.maximized),
      snapped: item.snapped === 'left' || item.snapped === 'right' ? item.snapped : 'none',
      openedAt: typeof item.openedAt === 'number' ? item.openedAt : now,
      lastFocusedAt: typeof item.lastFocusedAt === 'number' ? item.lastFocusedAt : now,
      crashCount: 0,
      recoveryKey: 0,
      args: item.args && typeof item.args === 'object' ? item.args : undefined,
    });
  }

  const compacted = compactZOrder(restored);
  const validFocused =
    snap.focusedId && compacted.windows.some((w) => w.id === snap.focusedId && !w.minimized)
      ? snap.focusedId
      : compacted.windows
          .filter((w) => !w.minimized)
          .sort((a, b) => b.zIndex - a.zIndex)[0]?.id ?? null;

  return { windows: compacted.windows, focusedId: validFocused, maxZ: compacted.nextZ };
}

function sessionStorageKey(userId: string): string {
  return `nos:session:v1:${userId}`;
}

export function saveSessionSnapshot(userId: string, windows: WindowState[], focusedId: string | null): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const snap = serializeSession(windows, focusedId);
    localStorage.setItem(sessionStorageKey(userId), JSON.stringify(snap));
  } catch {
    // Quota or private-mode restriction
  }
}

export function loadSessionSnapshot(userId: string): unknown {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(sessionStorageKey(userId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function clearSessionSnapshot(userId: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(sessionStorageKey(userId));
  } catch {
    // ignore
  }
}
