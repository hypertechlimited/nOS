import {
  CURRENT_SETTINGS_VERSION,
  DEFAULT_ACCESSIBILITY_SETTINGS,
  DEFAULT_AGENT_SECURITY_POLICY,
  DEFAULT_APP_FONT_SIZES,
  DEFAULT_AVATAR,
  DEFAULT_KEYBOARD_SETTINGS,
  DEFAULT_LOCALE,
  DEFAULT_MOUSE_SETTINGS,
  DEFAULT_PRINTER_SETTINGS,
  DEFAULT_SETTINGS,
  DEFAULT_WEATHER,
  type AppId,
  type ContinuityTarget,
  type FontSizePreset,
  type ResizeEdge,
  type ShellProfile,
  type SnapPreviewZone,
  type SnapZone,
  type UserSettings,
  type WindowAnimationPreset,
  type WindowBounds,
  type WindowLaunchArgs,
  type WindowState,
} from '../types/os.ts';
import { MOTION_EMOTIONS, MOTION_EXPRESSIONS, SPRING_PRESETS, type MotionEmotion, type MotionExpression, type SpringPresetId } from './physics.ts';

export const WORKSPACE_EDGE_PAD = 6;
export const WINDOW_TITLEBAR_H = 44;
export const Z_COMPACT_THRESHOLD = 500;
const SESSION_SCHEMA_VERSION = 1;

export const GLASS_OPACITY_BY_MODE: Record<'clear' | 'balanced' | 'solid', number> = {
  clear: 50,
  balanced: 75,
  solid: 95,
};

export function clampGlassOpacity(val: unknown): number | undefined {
  if (typeof val !== 'number' || !Number.isFinite(val)) return undefined;
  return Math.max(35, Math.min(100, Math.round(val)));
}

export function clampBackdropBlur(val: unknown): number | undefined {
  if (typeof val !== 'number' || !Number.isFinite(val)) return undefined;
  return Math.max(0, Math.min(40, Math.round(val)));
}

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
  snapped: SnapZone;
  workspace?: number;
  openedAt: number;
  lastFocusedAt: number;
  args?: WindowLaunchArgs;
}

export const WORKSPACE_COUNT = 4;

export function clampWorkspaceIndex(ws: unknown): number {
  if (typeof ws !== 'number' || !Number.isFinite(ws)) return 1;
  return Math.max(1, Math.min(WORKSPACE_COUNT, Math.round(ws)));
}

export interface ShellProfileMeta {
  id: ShellProfile;
  label: string;
  inspiration: string;
  summary: string;
  patch: Partial<UserSettings>;
}

export const SHELL_PROFILES: Record<ShellProfile, ShellProfileMeta> = {
  hybrid: {
    id: 'hybrid',
    label: 'nOS Hybrid',
    inspiration: 'Adaptive Liquid Shell',
    summary: 'Balanced optical glass chrome combining dock, snap zones, and quick controls.',
    patch: {
      shellProfile: 'hybrid',
      stageManagerEnabled: false,
      autoTilingEnabled: false,
      glassMode: 'balanced',
      windowAnimation: 'spring',
      windowCloseAnimation: 'genie',
    },
  },
  macos: {
    id: 'macos',
    label: 'macOS Quartz',
    inspiration: 'macOS Sequoia',
    summary: 'Expressive Genie minimize, refractive frosted surfaces, and floating dock.',
    patch: {
      shellProfile: 'macos',
      stageManagerEnabled: false,
      autoTilingEnabled: false,
      glassMode: 'balanced',
      windowAnimation: 'spring',
      windowCloseAnimation: 'genie',
    },
  },
  ipados: {
    id: 'ipados',
    label: 'iPadOS Stage',
    inspiration: 'iPadOS Stage Manager',
    summary: 'Left-edge Stage Manager rail grouping active workspace windows for instant switching.',
    patch: {
      shellProfile: 'ipados',
      stageManagerEnabled: true,
      autoTilingEnabled: false,
      glassMode: 'clear',
      windowAnimation: 'spring',
      windowCloseAnimation: 'scale',
    },
  },
  windows: {
    id: 'windows',
    label: 'Windows 11 Mica',
    inspiration: 'Windows 11 Fluent',
    summary: 'Crisp multi-column Snap Layouts, 60/40 priority splits, and clean scale transitions.',
    patch: {
      shellProfile: 'windows',
      stageManagerEnabled: false,
      autoTilingEnabled: false,
      glassMode: 'balanced',
      windowAnimation: 'glass',
      windowCloseAnimation: 'scale',
    },
  },
  harmony: {
    id: 'harmony',
    label: 'Harmony Spatial',
    inspiration: 'HarmonyOS Super Device',
    summary: 'Multi-device continuity handoff, high-blur translucent cards, and rapid dock flow.',
    patch: {
      shellProfile: 'harmony',
      stageManagerEnabled: true,
      autoTilingEnabled: false,
      glassMode: 'clear',
      windowAnimation: 'spring',
      windowCloseAnimation: 'genie',
    },
  },
  linux: {
    id: 'linux',
    label: 'Linux Tiling WM',
    inspiration: 'GNOME + Hyprland',
    summary: 'Automatic master-stack window tiling across 4 workspaces with crisp snap motion.',
    patch: {
      shellProfile: 'linux',
      stageManagerEnabled: false,
      autoTilingEnabled: true,
      glassMode: 'solid',
      windowAnimation: 'minimal',
      windowCloseAnimation: 'scale',
    },
  },
};

export interface ShellChromeSpec {
  profile: ShellProfile;
  dockShape: 'floating-pill' | 'taskbar' | 'bar' | 'spatial-pill';
  indicatorStyle: 'dot' | 'line' | 'bar' | 'pill';
  enableWaveZoom: boolean;
  enableBounce: boolean;
  topbarCompact: boolean;
  showHandoffShortcut: boolean;
  badgeLabel: string;
}

export function getShellProfileChrome(profile: ShellProfile = 'hybrid'): ShellChromeSpec {
  switch (profile) {
    case 'macos':
      return {
        profile: 'macos',
        dockShape: 'floating-pill',
        indicatorStyle: 'dot',
        enableWaveZoom: true,
        enableBounce: true,
        topbarCompact: false,
        showHandoffShortcut: false,
        badgeLabel: 'macOS Quartz',
      };
    case 'ipados':
      return {
        profile: 'ipados',
        dockShape: 'floating-pill',
        indicatorStyle: 'pill',
        enableWaveZoom: false,
        enableBounce: true,
        topbarCompact: false,
        showHandoffShortcut: false,
        badgeLabel: 'iPadOS Stage',
      };
    case 'windows':
      return {
        profile: 'windows',
        dockShape: 'taskbar',
        indicatorStyle: 'line',
        enableWaveZoom: false,
        enableBounce: false,
        topbarCompact: false,
        showHandoffShortcut: false,
        badgeLabel: 'Win 11 Mica',
      };
    case 'harmony':
      return {
        profile: 'harmony',
        dockShape: 'spatial-pill',
        indicatorStyle: 'pill',
        enableWaveZoom: true,
        enableBounce: true,
        topbarCompact: false,
        showHandoffShortcut: true,
        badgeLabel: 'Harmony Spatial',
      };
    case 'linux':
      return {
        profile: 'linux',
        dockShape: 'bar',
        indicatorStyle: 'bar',
        enableWaveZoom: false,
        enableBounce: false,
        topbarCompact: true,
        showHandoffShortcut: false,
        badgeLabel: 'Linux WM',
      };
    case 'hybrid':
    default:
      return {
        profile: 'hybrid',
        dockShape: 'floating-pill',
        indicatorStyle: 'dot',
        enableWaveZoom: true,
        enableBounce: true,
        topbarCompact: false,
        showHandoffShortcut: false,
        badgeLabel: 'nOS Hybrid',
      };
  }
}

export const SNAP_EDGE_THRESHOLD = 24;
export const SNAP_CORNER_BAND = 96;
export const SNAP_GUTTER = 6;

export const VALID_SNAP_ZONES = new Set<SnapZone>([
  'none',
  'left',
  'right',
  'top-left',
  'top-right',
  'bottom-left',
  'bottom-right',
  'left-60',
  'right-40',
  'left-third',
  'center-third',
  'right-third',
]);

export const SNAP_ZONE_LABELS: Record<Exclude<SnapPreviewZone, null>, string> = {
  maximize: 'Maximize',
  left: 'Left Half',
  right: 'Right Half',
  'top-left': 'Top Left Quarter',
  'top-right': 'Top Right Quarter',
  'bottom-left': 'Bottom Left Quarter',
  'bottom-right': 'Bottom Right Quarter',
  'left-60': 'Primary 60% Left',
  'right-40': 'Companion 40% Right',
  'left-third': 'Left Third Column',
  'center-third': 'Center Third Column',
  'right-third': 'Right Third Column',
};

/**
 * Pure hit-test mapping workspace-local pointer coordinates to one of 7 snap
 * preview zones (halves, top maximize, and four corners/quarters).
 */
export function detectSnapZone(
  pointerX: number,
  pointerY: number,
  workspaceW: number,
  workspaceH: number
): SnapPreviewZone {
  if (
    !Number.isFinite(pointerX) ||
    !Number.isFinite(pointerY) ||
    workspaceW < 420 ||
    workspaceH < 280
  ) {
    return null;
  }

  const x = pointerX;
  const y = pointerY;
  const edge = SNAP_EDGE_THRESHOLD;
  const corner = Math.min(SNAP_CORNER_BAND, Math.floor(Math.min(workspaceW, workspaceH) * 0.25));

  if (x <= edge) {
    if (y <= corner) return 'top-left';
    if (y >= workspaceH - corner) return 'bottom-left';
    return 'left';
  }
  if (x >= workspaceW - edge) {
    if (y <= corner) return 'top-right';
    if (y >= workspaceH - corner) return 'bottom-right';
    return 'right';
  }
  if (y <= edge) {
    if (x <= corner) return 'top-left';
    if (x >= workspaceW - corner) return 'top-right';
    return 'maximize';
  }
  if (y >= workspaceH - edge) {
    if (x <= corner) return 'bottom-left';
    if (x >= workspaceW - corner) return 'bottom-right';
  }
  return null;
}

/**
 * Computes exact pixel bounds for any snap zone matching WindowFrame CSS layout.
 */
export function computeSnapBounds(
  zone: Exclude<SnapPreviewZone, null>,
  workspaceW: number,
  workspaceH: number
): WindowBounds {
  const safeW = Math.max(260, Math.round(workspaceW));
  const safeH = Math.max(200, Math.round(workspaceH));
  if (zone === 'maximize') {
    return { x: 0, y: 0, width: safeW, height: safeH };
  }

  const pad = WORKSPACE_EDGE_PAD;
  const gutter = SNAP_GUTTER;
  const halfW = Math.floor((safeW - pad * 2 - gutter) / 2);
  const rightX = pad + halfW + gutter;
  const rightW = safeW - rightX - pad;

  const halfH = Math.floor((safeH - pad * 2 - gutter) / 2);
  const bottomY = pad + halfH + gutter;
  const bottomH = safeH - bottomY - pad;
  const fullH = safeH - pad * 2;
  const usableW = safeW - pad * 2;

  const left60W = Math.floor((usableW - gutter) * 0.6);
  const right40X = pad + left60W + gutter;
  const right40W = safeW - right40X - pad;

  const thirdW = Math.floor((usableW - gutter * 2) / 3);
  const centerThirdX = pad + thirdW + gutter;
  const rightThirdX = centerThirdX + thirdW + gutter;
  const rightThirdW = safeW - rightThirdX - pad;

  switch (zone) {
    case 'left':
      return { x: pad, y: pad, width: halfW, height: fullH };
    case 'right':
      return { x: rightX, y: pad, width: rightW, height: fullH };
    case 'top-left':
      return { x: pad, y: pad, width: halfW, height: halfH };
    case 'top-right':
      return { x: rightX, y: pad, width: rightW, height: halfH };
    case 'bottom-left':
      return { x: pad, y: bottomY, width: halfW, height: bottomH };
    case 'bottom-right':
      return { x: rightX, y: bottomY, width: rightW, height: bottomH };
    case 'left-60':
      return { x: pad, y: pad, width: left60W, height: fullH };
    case 'right-40':
      return { x: right40X, y: pad, width: right40W, height: fullH };
    case 'left-third':
      return { x: pad, y: pad, width: thirdW, height: fullH };
    case 'center-third':
      return { x: centerThirdX, y: pad, width: thirdW, height: fullH };
    case 'right-third':
      return { x: rightThirdX, y: pad, width: rightThirdW, height: fullH };
  }
}

/**
 * Computes master-stack Hyprland/i3-style tiling bounds for visible windows
 * on the active workspace.
 */
export function computeAutoTileBounds(
  windows: WindowState[],
  activeWorkspace: number,
  workspaceW: number,
  workspaceH: number
): Record<string, WindowBounds> {
  const ws = clampWorkspaceIndex(activeWorkspace);
  const active = windows
    .filter((w) => !w.minimized && clampWorkspaceIndex(w.workspace) === ws)
    .sort((a, b) => a.openedAt - b.openedAt);

  const out: Record<string, WindowBounds> = {};
  if (active.length === 0) return out;

  const pad = WORKSPACE_EDGE_PAD;
  const gutter = SNAP_GUTTER;
  const safeW = Math.max(260, Math.round(workspaceW));
  const safeH = Math.max(200, Math.round(workspaceH));

  if (active.length === 1) {
    out[active[0].id] = { x: pad, y: pad, width: safeW - pad * 2, height: safeH - pad * 2 };
    return out;
  }

  if (active.length === 2) {
    out[active[0].id] = computeSnapBounds('left', safeW, safeH);
    out[active[1].id] = computeSnapBounds('right', safeW, safeH);
    return out;
  }

  if (active.length === 3) {
    out[active[0].id] = computeSnapBounds('left', safeW, safeH);
    out[active[1].id] = computeSnapBounds('top-right', safeW, safeH);
    out[active[2].id] = computeSnapBounds('bottom-right', safeW, safeH);
    return out;
  }

  // 4+ windows: clean 2-column balanced grid on right/left
  const halfW = Math.floor((safeW - pad * 2 - gutter) / 2);
  const rightX = pad + halfW + gutter;
  const rightW = safeW - rightX - pad;
  const leftCount = Math.ceil(active.length / 2);
  const rightCount = active.length - leftCount;
  const usableH = safeH - pad * 2;

  const placeColumn = (items: WindowState[], colX: number, colW: number) => {
    const count = items.length;
    const cellH = Math.floor((usableH - gutter * Math.max(0, count - 1)) / count);
    items.forEach((win, idx) => {
      const y = pad + idx * (cellH + gutter);
      const height = idx === count - 1 ? safeH - pad - y : cellH;
      out[win.id] = { x: colX, y, width: colW, height: Math.max(120, height) };
    });
  };

  placeColumn(active.slice(0, leftCount), pad, halfW);
  if (rightCount > 0) {
    placeColumn(active.slice(leftCount), rightX, rightW);
  }
  return out;
}

/**
 * Computes a natural floating window origin when dragging out of maximized or
 * snapped mode so the pointer stays proportionally anchored on the titlebar.
 */
export function computeSnapDetachPosition(
  pointerX: number,
  pointerY: number,
  origW: number,
  origH: number,
  workspaceW: number,
  workspaceH: number
): { x: number; y: number } {
  const safeWsW = Math.max(260, workspaceW);
  const ratioX = Math.max(0.15, Math.min(0.85, pointerX / safeWsW));
  const rawX = pointerX - origW * ratioX;
  const rawY = pointerY - Math.round(WINDOW_TITLEBAR_H / 2);
  return clampDraggedPosition(rawX, rawY, origW, origH, workspaceW, workspaceH);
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
    weather: {
      ...DEFAULT_WEATHER,
      ...(input.weather && typeof input.weather === 'object' ? input.weather : {}),
      lat:
        typeof input.weather?.lat === 'number' && Number.isFinite(input.weather.lat)
          ? input.weather.lat
          : DEFAULT_WEATHER.lat,
      lon:
        typeof input.weather?.lon === 'number' && Number.isFinite(input.weather.lon)
          ? input.weather.lon
          : DEFAULT_WEATHER.lon,
      label:
        typeof input.weather?.label === 'string' && input.weather.label.trim()
          ? input.weather.label.trim()
          : DEFAULT_WEATHER.label,
      unit: input.weather?.unit === 'f' ? 'f' : 'c',
      source:
        input.weather?.source === 'geolocation' || input.weather?.source === 'maps'
          ? input.weather.source
          : 'manual',
    },
    backdropBlurPx: clampBackdropBlur(input.backdropBlurPx),
    glassOpacity: clampGlassOpacity(input.glassOpacity),
    seedMode:
      input.seedMode === 'wallpaper' || input.seedMode === 'custom' ? input.seedMode : 'theme',
    seedColor:
      typeof input.seedColor === 'string' && /^#[0-9a-fA-F]{3,6}$/.test(input.seedColor.trim())
        ? input.seedColor.trim()
        : undefined,
    physicsPreset:
      typeof input.physicsPreset === 'string' && input.physicsPreset in SPRING_PRESETS
        ? (input.physicsPreset as SpringPresetId)
        : 'expressive',
    motionExpression:
      typeof input.motionExpression === 'string' && input.motionExpression in MOTION_EXPRESSIONS
        ? (input.motionExpression as MotionExpression)
        : 'expressive',
    motionEmotion:
      typeof input.motionEmotion === 'string' && input.motionEmotion in MOTION_EMOTIONS
        ? (input.motionEmotion as MotionEmotion)
        : 'focused',
    motionSpeed:
      typeof input.motionSpeed === 'number' && Number.isFinite(input.motionSpeed)
        ? Math.max(0.6, Math.min(1.6, Number(input.motionSpeed.toFixed(2))))
        : 1,
    brightness:
      typeof input.brightness === 'number' && Number.isFinite(input.brightness)
        ? Math.max(40, Math.min(100, Math.round(input.brightness)))
        : 100,
    nightLight: Boolean(input.nightLight),
    nightLightStrength:
      typeof input.nightLightStrength === 'number' && Number.isFinite(input.nightLightStrength)
        ? Math.max(0, Math.min(100, Math.round(input.nightLightStrength)))
        : 45,
    doNotDisturb: Boolean(input.doNotDisturb),
    uiScale:
      typeof input.uiScale === 'number' && Number.isFinite(input.uiScale)
        ? Math.max(88, Math.min(125, Math.round(input.uiScale)))
        : 100,
    fontSizePreset: (
      input.fontSizePreset === 'xs' ||
      input.fontSizePreset === 'sm' ||
      input.fontSizePreset === 'md' ||
      input.fontSizePreset === 'lg' ||
      input.fontSizePreset === 'xl' ||
      input.fontSizePreset === 'xxl'
        ? input.fontSizePreset
        : 'md'
    ) as FontSizePreset,
    appFontSizes: {
      terminal:
        typeof input.appFontSizes?.terminal === 'number'
          ? Math.max(10, Math.min(20, Math.round(input.appFontSizes.terminal)))
          : DEFAULT_APP_FONT_SIZES.terminal,
      editor:
        typeof input.appFontSizes?.editor === 'number'
          ? Math.max(10, Math.min(22, Math.round(input.appFontSizes.editor)))
          : DEFAULT_APP_FONT_SIZES.editor,
      reader:
        typeof input.appFontSizes?.reader === 'number'
          ? Math.max(11, Math.min(22, Math.round(input.appFontSizes.reader)))
          : DEFAULT_APP_FONT_SIZES.reader,
    },
    windowAnimation: (
      input.windowAnimation === 'spring' ||
      input.windowAnimation === 'glass' ||
      input.windowAnimation === 'minimal' ||
      input.windowAnimation === 'instant'
        ? input.windowAnimation
        : 'spring'
    ) as WindowAnimationPreset,
    windowCloseAnimation: input.windowCloseAnimation === 'scale' ? 'scale' : 'genie',
    powerProfile:
      input.powerProfile === 'eco' ||
      input.powerProfile === 'balanced' ||
      input.powerProfile === 'performance'
        ? input.powerProfile
        : 'balanced',
    ecoAutoMinimalMotion: input.ecoAutoMinimalMotion !== false,
    ecoReduceBlur: input.ecoReduceBlur !== false,
    ecoAutoHibernateIdle: input.ecoAutoHibernateIdle !== false,
    autoRestoreBalancedOnAC: input.autoRestoreBalancedOnAC !== false,
    autoEcoEnabled: input.autoEcoEnabled !== false,
    autoEcoThresholdPercent:
      typeof input.autoEcoThresholdPercent === 'number' && Number.isFinite(input.autoEcoThresholdPercent)
        ? Math.max(5, Math.min(50, Math.round(input.autoEcoThresholdPercent)))
        : 20,
    collapsedControlGroups: Array.isArray(input.collapsedControlGroups)
      ? input.collapsedControlGroups.filter((g): g is string => typeof g === 'string')
      : [],
    collapsedSettingsSidebar: Boolean(input.collapsedSettingsSidebar),
    dockAutoCollapse: Boolean(input.dockAutoCollapse),
    focusTopBar: Boolean(input.focusTopBar),
    agentSecurity: {
      ...DEFAULT_AGENT_SECURITY_POLICY,
      ...(input.agentSecurity && typeof input.agentSecurity === 'object' ? input.agentSecurity : {}),
      allowedTools:
        input.agentSecurity?.allowedTools && typeof input.agentSecurity.allowedTools === 'object'
          ? input.agentSecurity.allowedTools
          : DEFAULT_AGENT_SECURITY_POLICY.allowedTools,
      vfsPathLocks: Array.isArray(input.agentSecurity?.vfsPathLocks)
        ? input.agentSecurity.vfsPathLocks.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
        : DEFAULT_AGENT_SECURITY_POLICY.vfsPathLocks,
    },
    mouse: {
      ...DEFAULT_MOUSE_SETTINGS,
      ...(input.mouse && typeof input.mouse === 'object' ? input.mouse : {}),
    },
    keyboard: {
      ...DEFAULT_KEYBOARD_SETTINGS,
      ...(input.keyboard && typeof input.keyboard === 'object' ? input.keyboard : {}),
    },
    printer: {
      ...DEFAULT_PRINTER_SETTINGS,
      ...(input.printer && typeof input.printer === 'object' ? input.printer : {}),
    },
    accessibility: {
      ...DEFAULT_ACCESSIBILITY_SETTINGS,
      ...(input.accessibility && typeof input.accessibility === 'object' ? input.accessibility : {}),
    },
    shellProfile: (
      input.shellProfile === 'macos' ||
      input.shellProfile === 'ipados' ||
      input.shellProfile === 'windows' ||
      input.shellProfile === 'harmony' ||
      input.shellProfile === 'linux'
        ? input.shellProfile
        : 'hybrid'
    ) as ShellProfile,
    stageManagerEnabled: Boolean(input.stageManagerEnabled),
    autoTilingEnabled: Boolean(input.autoTilingEnabled),
    continuityTarget: (
      input.continuityTarget === 'tablet' || input.continuityTarget === 'mobile'
        ? input.continuityTarget
        : 'desktop'
    ) as ContinuityTarget,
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
      workspace: clampWorkspaceIndex(w.workspace),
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
      snapped:
        typeof item.snapped === 'string' && VALID_SNAP_ZONES.has(item.snapped as SnapZone)
          ? (item.snapped as SnapZone)
          : 'none',
      workspace: clampWorkspaceIndex(item.workspace),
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

export interface CompositorProfileRecommendation {
  lowPower: boolean;
  reason: string;
  recommendedBlurPx: number;
  recommendedGlassMode: 'solid' | 'balanced';
}

export function detectLowPowerCompositor(input?: {
  deviceMemoryGb?: number | null;
  hardwareConcurrency?: number | null;
  rendererName?: string | null;
}): CompositorProfileRecommendation {
  const mem = input?.deviceMemoryGb ?? null;
  const cores = input?.hardwareConcurrency ?? null;
  const renderer = String(input?.rendererName || '').toLowerCase();

  if (/llvmpipe|swiftshader|softpipe|microsoft basic render|lavapipe/.test(renderer)) {
    return {
      lowPower: true,
      reason: `Software GPU renderer detected (${input?.rendererName})`,
      recommendedBlurPx: 0,
      recommendedGlassMode: 'solid',
    };
  }
  if (typeof mem === 'number' && mem > 0 && mem <= 2) {
    return {
      lowPower: true,
      reason: `Constrained host memory (${mem} GB)`,
      recommendedBlurPx: 4,
      recommendedGlassMode: 'solid',
    };
  }
  if (typeof cores === 'number' && cores > 0 && cores <= 2) {
    return {
      lowPower: true,
      reason: `Low-core CPU host (${cores} cores)`,
      recommendedBlurPx: 6,
      recommendedGlassMode: 'solid',
    };
  }
  return {
    lowPower: false,
    reason: 'Hardware-accelerated compositor path',
    recommendedBlurPx: 22,
    recommendedGlassMode: 'balanced',
  };
}

