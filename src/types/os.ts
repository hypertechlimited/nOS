import type { MotionEmotion, MotionExpression, SpringPresetId } from '../lib/physics';

export type ThemeId =
  | 'liquid'
  | 'atelier'
  | 'parchment'
  | 'aurora'
  | 'graphite'
  | 'midnight'
  | 'ocean'
  | 'sunset'
  | 'paper';
export type GlassMode = 'clear' | 'balanced' | 'solid';
export type SeedMode = 'theme' | 'wallpaper' | 'custom';
export type SoundPack = 'crystal' | 'minimal' | 'retro';
export type LayoutMode = 'desktop' | 'tablet' | 'mobile';
export type ShellProfile = 'hybrid' | 'macos' | 'ipados' | 'windows' | 'harmony' | 'linux';
export type ContinuityTarget = 'desktop' | 'tablet' | 'mobile';

export type AppId =
  | 'files'
  | 'terminal'
  | 'gpulab'
  | 'synth'
  | 'plugins'
  | 'taskmgr'
  | 'settings'
  | 'textpad'
  | 'calculator'
  | 'draw'
  | 'preview'
  | 'htmlviewer'
  | 'music'
  | 'video'
  | 'calendar'
  | 'contacts'
  | 'clock'
  | 'maps'
  | 'appstore'
  | 'youtube'
  | 'gmail'
  | 'kernellogs'
  | 'messenger'
  | 'remote'
  | 'devstudio'
  | 'webapp'
  | 'browser'
  | 'security';

export type AvatarPresetId = 'orbit' | 'prism' | 'aurora' | 'lotus' | 'bot' | 'wave';

export interface UserAvatar {
  kind: 'initials' | 'preset' | 'custom';
  value: string;
}

export interface UserLocaleSettings {
  region: string;
  hour12: boolean;
  showSeconds: boolean;
  showBsDate: boolean;
  worldClocks: string[];
}

export type ResizeEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export type SnapZone =
  | 'none'
  | 'left'
  | 'right'
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'left-60'
  | 'right-40'
  | 'left-third'
  | 'center-third'
  | 'right-third';

export type SnapPreviewZone = Exclude<SnapZone, 'none'> | 'maximize' | null;

export interface WeatherSettings {
  lat: number;
  lon: number;
  label: string;
  unit: 'c' | 'f';
  source: 'geolocation' | 'manual' | 'maps';
}

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WindowHealthEntry {
  status: 'nominal' | 'unresponsive' | 'crashed';
  lastError?: string;
  lastErrorAt?: number;
  stallCount: number;
  lastStallAt?: number;
}

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  role: 'admin' | 'user';
  createdAt: string;
  lastLoginAt: string | null;
}

export interface AuthStatus {
  needsSetup: boolean;
  allowRegistration: boolean;
  user: PublicUser | null;
  activeSessions: number;
}

export interface SystemInfo {
  name: string;
  version: string;
  coiEnabled: boolean;
  nodeVersion: string;
  authenticated: boolean;
  uptimeSeconds: number;
}

export interface ServerMetricSample {
  timestamp: number;
  cpuPercent: number;
  ramPercent: number;
  ramUsedBytes: number;
  ramTotalBytes: number;
  rssBytes: number;
  uptimeSeconds: number;
}

export interface ServerMetricsResponse {
  cpuCores: number;
  current: ServerMetricSample;
  history: ServerMetricSample[];
}

export interface WindowThumbnail {
  windowId: string;
  dataUrl: string | null;
  excerpt: string[];
  aspect: number;
  capturedAt: number;
}

export interface MouseSettings {
  pointerSize: 'normal' | 'large';
  pointerSpeed: number;
  naturalScroll: boolean;
  doubleClickMs: number;
  primaryButton: 'left' | 'right';
  hapticFeedback: boolean;
}

export interface KeyboardSettings {
  layout: string;
  repeatDelayMs: number;
  repeatRate: number;
  focusOutline: boolean;
  shortcutHints: boolean;
}

export interface PrinterSettings {
  paperSize: 'A4' | 'Letter' | 'Legal';
  orientation: 'portrait' | 'landscape';
  colorMode: 'color' | 'grayscale';
  includeBackground: boolean;
}

export interface AccessibilitySettings {
  highContrast: boolean;
  largeText: boolean;
  boldText: boolean;
}

export const DEFAULT_MOUSE_SETTINGS: MouseSettings = {
  pointerSize: 'normal',
  pointerSpeed: 1,
  naturalScroll: true,
  doubleClickMs: 320,
  primaryButton: 'left',
  hapticFeedback: true,
};

export const DEFAULT_KEYBOARD_SETTINGS: KeyboardSettings = {
  layout: 'en-US',
  repeatDelayMs: 300,
  repeatRate: 30,
  focusOutline: true,
  shortcutHints: true,
};

export const DEFAULT_PRINTER_SETTINGS: PrinterSettings = {
  paperSize: 'A4',
  orientation: 'portrait',
  colorMode: 'color',
  includeBackground: false,
};

export const DEFAULT_ACCESSIBILITY_SETTINGS: AccessibilitySettings = {
  highContrast: false,
  largeText: false,
  boldText: false,
};

export type WindowAnimationPreset = 'spring' | 'glass' | 'minimal' | 'instant';
export type WindowCloseAnimation = 'genie' | 'scale';
export type FontSizePreset = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'xxl';
export type AgentSecurityPreset = 'locked_down' | 'guided' | 'developer';

export interface AppFontSizes {
  terminal: number;
  editor: number;
  reader: number;
}

export interface AgentSecurityPolicy {
  readOnlySafeMode: boolean;
  allowedTools: Record<string, boolean>;
  vfsPathLocks: string[];
  redactSecrets: boolean;
  autoLockMinutes: number;
  securityPreset: AgentSecurityPreset;
}

export const DEFAULT_APP_FONT_SIZES: AppFontSizes = {
  terminal: 12,
  editor: 13,
  reader: 14,
};

export const DEFAULT_AGENT_SECURITY_POLICY: AgentSecurityPolicy = {
  readOnlySafeMode: true,
  allowedTools: {},
  vfsPathLocks: ['home:/Documents', 'home:/Notes', 'home:/Downloads'],
  redactSecrets: true,
  autoLockMinutes: 15,
  securityPreset: 'guided',
};

export const CURRENT_SETTINGS_VERSION = 3;

export type UiDensity = 'compact' | 'default' | 'comfortable';

export interface UserSettings {
  settingsVersion: number;
  theme: ThemeId;
  glassMode: GlassMode;
  wallpaper: string;
  soundEnabled: boolean;
  soundVolume: number;
  soundPack: SoundPack;
  reducedMotion: boolean;
  pinnedApps: AppId[];
  fluidLighting: boolean;
  physicsPreset?: SpringPresetId;
  avatar?: UserAvatar;
  locale?: UserLocaleSettings;
  weather?: WeatherSettings;
  backdropBlurPx?: number;
  glassOpacity?: number;
  seedMode?: SeedMode;
  seedColor?: string;
  motionExpression?: MotionExpression;
  motionEmotion?: MotionEmotion;
  motionSpeed?: number;
  brightness?: number;
  nightLight?: boolean;
  nightLightStrength?: number;
  doNotDisturb?: boolean;
  uiScale?: number;
  fontSizePreset?: FontSizePreset;
  appFontSizes?: AppFontSizes;
  windowAnimation?: WindowAnimationPreset;
  windowCloseAnimation?: WindowCloseAnimation;
  powerProfile?: KernelPowerProfile;
  ecoAutoMinimalMotion?: boolean;
  ecoReduceBlur?: boolean;
  ecoAutoHibernateIdle?: boolean;
  autoRestoreBalancedOnAC?: boolean;
  autoEcoEnabled?: boolean;
  autoEcoThresholdPercent?: number;
  collapsedControlGroups?: string[];
  collapsedSettingsSidebar?: boolean;
  dockAutoCollapse?: boolean;
  focusTopBar?: boolean;
  agentSecurity?: AgentSecurityPolicy;
  mouse?: MouseSettings;
  keyboard?: KeyboardSettings;
  printer?: PrinterSettings;
  accessibility?: AccessibilitySettings;
  widgets?: DesktopWidgetConfig[];
  showWidgets?: boolean;
  showDockTrash?: boolean;
  animateIcons?: boolean;
  colorScheme?: 'auto' | 'light' | 'dark';
  shellProfile?: ShellProfile;
  stageManagerEnabled?: boolean;
  autoTilingEnabled?: boolean;
  continuityTarget?: ContinuityTarget;
  density?: UiDensity;
}

export const DEFAULT_WEATHER: WeatherSettings = {
  lat: 27.7172,
  lon: 85.324,
  label: 'Kathmandu',
  unit: 'c',
  source: 'manual',
};

export const DEFAULT_LOCALE: UserLocaleSettings = {
  region: 'local',
  hour12: false,
  showSeconds: false,
  showBsDate: true,
  worldClocks: ['Asia/Kathmandu', 'UTC', 'America/New_York', 'Asia/Tokyo'],
};

export const DEFAULT_AVATAR: UserAvatar = {
  kind: 'preset',
  value: 'orbit',
};

export const DEFAULT_SETTINGS: UserSettings = {
  settingsVersion: CURRENT_SETTINGS_VERSION,
  theme: 'liquid',
  glassMode: 'balanced',
  wallpaper: 'vector:orbital',
  soundEnabled: true,
  soundVolume: 0.72,
  soundPack: 'crystal',
  reducedMotion: false,
  pinnedApps: [
    'files',
    'textpad',
    'terminal',
    'calculator',
    'calendar',
    'clock',
    'settings',
    'taskmgr',
    'preview',
    'video',
    'appstore',
    'browser',
  ],
  fluidLighting: true,
  physicsPreset: 'expressive',
  motionExpression: 'expressive',
  motionEmotion: 'focused',
  motionSpeed: 1,
  seedMode: 'theme',
  avatar: DEFAULT_AVATAR,
  locale: DEFAULT_LOCALE,
  weather: DEFAULT_WEATHER,
  brightness: 100,
  nightLight: false,
  nightLightStrength: 45,
  doNotDisturb: false,
  uiScale: 100,
  mouse: DEFAULT_MOUSE_SETTINGS,
  keyboard: DEFAULT_KEYBOARD_SETTINGS,
  printer: DEFAULT_PRINTER_SETTINGS,
  accessibility: DEFAULT_ACCESSIBILITY_SETTINGS,
  showWidgets: true,
  showDockTrash: true,
  animateIcons: true,
  colorScheme: 'auto',
  shellProfile: 'hybrid',
  stageManagerEnabled: false,
  autoTilingEnabled: false,
  continuityTarget: 'desktop',
  density: 'default',
};

export interface RecentFileEntry {
  path: string;
  name: string;
  appId: AppId;
  openedAt: number;
}

export interface VfsEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  mtime: number;
  mime: string;
}

export interface TrashEntry {
  id: string;
  name: string;
  originalPath: string;
  trashName: string;
  isDirectory: boolean;
  size: number;
  deletedAt: number;
}

export interface StorageUsageSummary {
  totalBytes: number;
  fileCount: number;
  dirCount: number;
  breakdown: Array<{ folder: string; bytes: number; files: number }>;
}

export interface SnapshotManifest {
  id: string;
  label: string;
  createdAt: string;
  fileCount: number;
  totalBytes: number;
}

export interface ClipboardEntry {
  id: string;
  text: string;
  source: string;
  createdAt: number;
  pinned: boolean;
}

export type NativeServiceId =
  | 'hald'
  | 'vfsd'
  | 'authd'
  | 'windowd'
  | 'audiod'
  | 'notifyd'
  | 'clipboardd'
  | 'timerd'
  | 'syncd'
  | 'workflowd'
  | 'agentd';

export type NativeServiceState = 'running' | 'degraded' | 'stopped';

export type HalTarget = 'browser-host' | 'server-host' | 'desktop-tauri' | 'linux-session';

export type AppTier = 'core' | 'beta' | 'lab';

export type AppPermission =
  | 'vfs:read'
  | 'vfs:write'
  | 'network'
  | 'location'
  | 'audio'
  | 'camera'
  | 'pty'
  | 'mcp:invoke'
  | 'system:power';

export type AgentSessionStatus = 'idle' | 'requesting' | 'active' | 'paused';
export type AgentScope = 'read' | 'write' | 'control';
export type AgentAuditOutcome =
  | 'granted'
  | 'denied'
  | 'blocked'
  | 'paused'
  | 'resumed'
  | 'stopped'
  | 'expired'
  | 'redacted'
  | 'locked';

export interface AgentSessionRequest {
  id: string;
  actor: string;
  source: 'mcp' | 'workflow' | 'remote';
  scope: AgentScope;
  toolName?: string;
  targetPath?: string;
  summary: string;
  ttlSeconds: number;
  requestedAt: number;
}

export interface AgentAuditEntry {
  id: string;
  actor: string;
  source: 'mcp' | 'workflow' | 'remote';
  scope: AgentScope;
  toolName?: string;
  targetPath?: string;
  outcome: AgentAuditOutcome;
  detail: string;
  ts: number;
}

export interface AgentBrokerState {
  status: AgentSessionStatus;
  sessionLocked: boolean;
  policy: AgentSecurityPolicy;
  activeSession: {
    id: string;
    actor: string;
    source: 'mcp' | 'workflow' | 'remote';
    scope: AgentScope;
    grantedAt: number;
    expiresAt: number;
    pauseReason?: string;
    lockedPaths?: string[];
  } | null;
  pendingRequest: AgentSessionRequest | null;
  history: AgentAuditEntry[];
}

export interface NativeServiceDescriptor {
  id: NativeServiceId;
  name: string;
  role: string;
  status: NativeServiceState;
  startedAt: number;
  restarts: number;
  detail: string;
  critical?: boolean;
}

export interface HalLocationReading {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  altitudeMeters: number | null;
  headingDeg: number | null;
  speedMps: number | null;
  timestamp: number;
  precision: 'exact' | 'coarse';
  source: 'browser-geolocation' | 'tauri-native' | 'linux-geoclue2';
}

export interface HalNetworkFetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface HalNetworkFetchResult {
  ok: boolean;
  status: number;
  statusText: string;
  finalUrl: string;
  headers: Record<string, string>;
  body: string;
  truncated: boolean;
  elapsedMs: number;
  transport: 'server-proxy' | 'direct-fetch';
}

export interface HalCapabilitiesSnapshot {
  target: HalTarget | 'bios-target';
  cpuCores: number;
  deviceMemoryGb: number | null;
  displayWidth: number;
  displayHeight: number;
  pixelRatio: number;
  online: boolean;
  connectionType: string | null;
  webGpuAvailable: boolean;
  webGpuAdapterName: string | null;
  wasmAvailable: boolean;
  opfsAvailable: boolean;
  localFsAvailable: boolean;
  coiActive: boolean;
  sharedArrayBuffer: boolean;
  wakeLockSupported: boolean;
  wakeLockActive: boolean;
  geolocationSupported?: boolean;
  storageUsageBytes: number | null;
  storageQuotaBytes: number | null;
  controllers?: {
    power: boolean;
    network: boolean;
    location?: boolean;
    audio: boolean;
    display: boolean;
    storage: boolean;
    pty: boolean;
    launcher: boolean;
    auth: boolean;
  };
}

export interface WindowLaunchArgs {
  path?: string;
  openFilePath?: string;
  tab?: string;
  search?: string;
  coords?: {
    lat: number;
    lon: number;
    label?: string;
  };
  compose?: {
    to?: string;
    subject?: string;
    body?: string;
  };
  webappPkgId?: string;
  searchQuery?: string;
}

export interface WindowState {
  id: string;
  appId: AppId;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
  restoreBounds?: WindowBounds;
  zIndex: number;
  minimized: boolean;
  maximized: boolean;
  snapped: SnapZone;
  workspace?: number;
  openedAt: number;
  lastFocusedAt: number;
  crashCount: number;
  recoveryKey: number;
  args?: WindowLaunchArgs;
}

export interface ToastItem {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}

export interface OsNotificationItem {
  id: string;
  appId: AppId;
  title: string;
  message: string;
  tone: ToastItem['tone'];
  createdAt: number;
  read: boolean;
}

export interface WindowManagerBridge {
  windows: WindowState[];
  focusedId: string | null;
  activeWorkspace?: number;
  healthMap: Record<string, WindowHealthEntry>;
  workspaceSize: { width: number; height: number };
  longTaskCount: number;
  lastLongTaskMs: number;
  swUpdateReady: boolean;
  swVersion: string | null;
  focusWindow: (id: string) => void;
  switchWorkspace?: (ws: number) => void;
  closeWindow: (id: string) => void;
  restartWindow: (id: string) => void;
  resetWindowBounds: (id: string) => void;
  resetAllBounds: () => void;
  clearSavedSession: () => void;
  applySwUpdate: () => void;
}

export interface AppRuntimeProps {
  windowId: string;
  isFocused: boolean;
  args?: WindowLaunchArgs;
  user: PublicUser;
  settings: UserSettings;
  layoutMode: LayoutMode;
  updateSettings: (patch: Partial<UserSettings>) => Promise<void>;
  openApp: (appId: AppId, args?: WindowLaunchArgs, opts?: { forceNewWindow?: boolean }) => void;
  recordRecent: (path: string, appId: AppId) => void;
  notify: (message: string, tone?: ToastItem['tone'], appId?: AppId) => void;
  playSound: (kind: 'click' | 'open' | 'close' | 'notify' | 'error' | 'trash' | 'sync') => void;
  onTitleChange?: (title: string) => void;
  onSignOut: () => Promise<void>;
  windowManager?: WindowManagerBridge;
}

export interface SyncFileMeta {
  relPath: string;
  size: number;
  mtime: number;
  hash: string;
}

export type SyncAction = 'push' | 'pull' | 'delete-local' | 'delete-remote' | 'conflict' | 'equal';

export interface SyncDiffItem {
  relPath: string;
  action: SyncAction;
  reason: string;
  local?: SyncFileMeta;
  remote?: SyncFileMeta;
}

export type McpToolSafety = 'read' | 'write';

export interface McpToolSpec {
  name: string;
  connectorId: 'mcp-vfs' | 'mcp-system' | 'mcp-workspace' | 'mcp-security';
  description: string;
  safety: McpToolSafety;
  inputSchema: Record<string, unknown>;
  defaultArgs: Record<string, unknown>;
  run: (args: Record<string, unknown>) => Promise<unknown>;
}

export interface NlCommandIntent {
  id: string;
  kind: 'tool' | 'workflow';
  title: string;
  summary: string;
  toolName?: string;
  args?: Record<string, unknown>;
  workflowId?: string;
  safety: McpToolSafety;
  mutating: boolean;
}

export type WorkflowTriggerKind = 'manual' | 'interval' | 'daily' | 'vfs_change';

export interface WorkflowStep {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
}

export interface WorkflowRule {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  triggerKind: WorkflowTriggerKind;
  intervalMin?: number;
  dailyTime?: string; // HH:MM
  pathPrefix?: string;
  allowAutoMutate: boolean;
  steps: WorkflowStep[];
  lastRunAt?: number;
  lastTriggeredMinute?: string;
  createdAt: number;
}

export interface WorkflowPendingApproval {
  id: string;
  ruleId: string;
  ruleName: string;
  stepIndex: number;
  toolName: string;
  args: Record<string, unknown>;
  reason: string;
  createdAt: number;
}

export interface WorkflowRunLog {
  id: string;
  ruleId: string;
  ruleName: string;
  triggerKind: WorkflowTriggerKind;
  status: 'ok' | 'error' | 'awaiting_approval';
  summary: string;
  startedAt: number;
  durationMs: number;
}

export type KernelEventSource = 'kernel' | 'vfs' | 'ws' | 'audit';
export type KernelEventLevel = 'info' | 'warn' | 'error';

export interface KernelEventEntry {
  id: string;
  ts: number;
  source: KernelEventSource;
  level: KernelEventLevel;
  action: string;
  summary: string;
  meta?: Record<string, unknown>;
}

export interface PublicSessionDescriptor {
  id: string;
  createdAt: number;
  expiresAt: number;
  userAgent: string;
  isCurrent: boolean;
}

export interface AuditLogItem {
  id: string;
  ts: number;
  actorUserId: string;
  actorUsername: string;
  category: 'auth' | 'session' | 'ws' | 'vfs' | 'remote' | 'admin' | 'chat';
  level: KernelEventLevel;
  action: string;
  detail: string;
  ipHint?: string;
}

export interface CommChannelItem {
  id: string;
  name: string;
  kind: 'room' | 'dm';
  memberIds: string[];
  createdAt: number;
}

export interface CommMessageItem {
  id: string;
  channelId: string;
  senderId: string;
  senderName: string;
  senderUsername: string;
  text: string;
  createdAt: number;
}

export interface DirectoryUser {
  id: string;
  username: string;
  displayName: string;
  role: 'admin' | 'user';
}

export interface PresenceUser {
  userId: string;
  username: string;
  displayName: string;
  role: string;
  connections: number;
}

export interface RemoteWindowSnapshot {
  id: string;
  appId: string;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  minimized: boolean;
  maximized: boolean;
  snapped: string;
  focused: boolean;
}

// ---- Desktop & Dock Widgets ----

export type DesktopWidgetKind =
  | 'notes'
  | 'clock'
  | 'weather'
  | 'battery'
  | 'sysmon'
  | 'timer'
  | 'music'
  | 'calendar'
  | 'tasks';

export interface DesktopWidgetConfig {
  id: string;
  kind: DesktopWidgetKind;
  enabled: boolean;
  x: number;
  y: number;
  size?: 'sm' | 'md';
  collapsed?: boolean;
}

// ---- Advanced nOS Kernel Primitives ----

export type KernelProcessState = 'running' | 'ready' | 'sleeping' | 'blocked' | 'zombie';

export type KernelSignal = 'SIGINT' | 'SIGTERM' | 'SIGSTOP' | 'SIGCONT' | 'SIGKILL';

export type KernelCapability =
  | 'vfs:read'
  | 'vfs:write'
  | 'network'
  | 'location'
  | 'audio'
  | 'clipboard'
  | 'notify'
  | 'storage'
  | 'ipc:send'
  | 'kernel:read'
  | 'pwa:wrap'
  | 'system:power';

export type KernelSyscallName =
  | 'sys_open'
  | 'sys_read'
  | 'sys_write'
  | 'sys_spawn'
  | 'sys_kill'
  | 'sys_renice'
  | 'sys_ipc_send'
  | 'sys_mem_alloc'
  | 'sys_mem_free'
  | 'sys_mem_stat'
  | 'sys_cap_check';

export interface KernelProcess {
  pid: number;
  ppid: number;
  name: string;
  appId?: string;
  windowId?: string;
  kind: 'kernel' | 'daemon' | 'app' | 'sandbox';
  state: KernelProcessState;
  priority: number;
  cpuTicks: number;
  cpuTimeMs: number;
  pages: number;
  capabilities: KernelCapability[];
  startedAt: number;
  lastSignal?: KernelSignal;
}

export interface KernelMemoryStats {
  pageSizeKb: number;
  totalPages: number;
  usedPages: number;
  freePages: number;
  kernelPages: number;
  userPages: number;
  pageFaults: number;
  utilizationPct: number;
}

export interface KernelIpcMessage {
  id: string;
  ts: number;
  channel: string;
  sender: string;
  payload: unknown;
  deliveredTo: number;
}

export interface KernelSyscallRecord {
  id: number;
  ts: number;
  name: KernelSyscallName;
  caller: string;
  args: Record<string, unknown>;
  status: 'ok' | 'denied' | 'error';
  latencyMs: number;
}

export type KernelPowerProfile = 'eco' | 'balanced' | 'performance';

export interface KernelEfficiencySummary {
  profile: KernelPowerProfile;
  tickIntervalMs: number;
  quantumMs: number;
  activeProcesses: number;
  sleepingProcesses: number;
  blockedProcesses: number;
  reclaimedPagesTotal: number;
  avgSyscallLatencyMs: number;
  bottlenecks: Array<{
    id: string;
    severity: 'ok' | 'warn' | 'high';
    area: string;
    detail: string;
    recommendation: string;
  }>;
}

// ---- Wrapped PWA Packages (nOS Native SDK / Dev Studio) ----

export interface PwaProbeReport {
  url: string;
  finalUrl: string;
  reachable: boolean;
  status: number;
  embeddable: boolean;
  xFrameOptions: string | null;
  frameAncestors: string | null;
  manifestUrl: string | null;
  manifestScore: number | null;
  manifestName: string | null;
  hasServiceWorkerHint: boolean;
  issues: string[];
  checkedAt: number;
}

export interface WrappedPwaPackage {
  id: string;
  name: string;
  shortName: string;
  description: string;
  version: string;
  accent: string;
  mode: 'html' | 'url' | 'bundle';
  format?: 'nospkg/v1' | 'nospkg/v2';
  html?: string;
  url?: string;
  entryPoint?: string;
  bundleFileCount?: number;
  bundleSizeBytes?: number;
  serverHosted?: boolean;
  integrityHash?: string;
  windowOverlay?: boolean;
  compatShim?: boolean;
  fileHandlers?: Array<{ action: string; accept: Record<string, string[]> }>;
  shortcuts?: Array<{ name: string; url: string }>;
  pwaReport?: PwaProbeReport;
  capabilities: KernelCapability[];
  manifestJson?: string;
  installedAt: number;
  updatedAt: number;
}

// ---- Native C11 Daemon (nos-hald) & SQLite WAL Telemetry ----

export interface NativeDaemonStatus {
  available: boolean;
  binaryInstalled: boolean;
  socketPath: string;
  version: string | null;
  error?: string;
}

export interface NativeHostProcess {
  pid: number;
  ppid: number;
  state: string;
  nice: number;
  rss_bytes: number;
  utime_ticks: number;
  stime_ticks: number;
  uid: number;
  name: string;
}

export interface NativeHalHardwareProbe {
  cgroup: {
    v2: boolean;
    freeze_writable: boolean;
    memory_reclaim_writable: boolean;
    memory_current_bytes: number;
    controllers: string;
  };
  battery: {
    present: boolean;
    capacity_pct: number;
    status: string;
    ac_online: boolean;
    supply: string;
  };
  net: Array<{
    name: string;
    operstate: string;
    wireless: boolean;
    rx_bytes: number;
    tx_bytes: number;
  }>;
  audio: {
    available: boolean;
    volume_pct: number;
    muted: boolean;
  };
  wayland: {
    active: boolean;
    display: string;
    labwc: boolean;
  };
}

export interface NativeDesktopAppEntry {
  id: string;
  name: string;
  exec: string;
  icon: string;
  categories: string;
}

export interface SqliteStorageStatus {
  enabled: boolean;
  dbPath: string;
  journalMode: string;
  synchronous: string;
  pageSize: number;
  pageCount: number;
  schemaVersion: number;
  kvCount: number;
  telemetryCount: number;
  dbBytes: number;
  walBytes: number;
}
