import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Upload } from 'lucide-react';
import { APP_MAP, findAppForFile } from '../lib/apps';
import { extractSeedFromWallpaper } from '../lib/colorExtract';
import { buildSystemColorTokens } from '../lib/colorTokens';
import { setNativeAppBadge } from '../lib/nativeDevices';
import { appendOsNotification, markAppNotificationsRead, getUnreadCountByApp } from '../lib/notifications';
import { computeMotionSystemVars } from '../lib/physics';
import { loadRecentFiles, recordRecentFile } from '../lib/recents';
import { detectRuntimeEnvironment, readPwaLaunchIntent } from '../lib/runtimeAdapter';
import { playOsSound, type SoundKind } from '../lib/sound';
import { NOS_VERSION } from '../lib/staticMode';
import { applyWaitingSwUpdate } from '../lib/swUpdates';
import { captureWindowThumbnail } from '../lib/thumbnails';
import {
  joinVfsPath,
  parentVfsPath,
  validateEntryName,
  vfsList,
  vfsListTrash,
  vfsMkdir,
  vfsMoveToTrash,
  vfsRename,
  vfsWriteBuffer,
  vfsWriteText,
} from '../lib/vfs';
import { runViewTransition } from '../lib/viewTransition';
import { THEME_META_COLORS, isLightTheme } from '../lib/themes';
import {
  clampBackdropBlur,
  clampWorkspaceIndex,
  computeDesktopIconRows,
  computeSnapBounds,
  getMruWindowIds,
} from '../lib/windowManager';
import { useDisplayTier } from '../hooks/useShellMode';
import { useWindowManager } from '../hooks/useWindowManager';
import { resolveFontScale } from '../lib/securityPolicy';
import { agentBroker } from '../services/agentBroker';
import { antivirusService } from '../services/antivirusService';
import { batteryService } from '../services/batteryService';
import { clipboardService } from '../services/clipboardService';
import { CONTINUITY_TARGET_LABELS, continuityService } from '../services/continuityService';
import { nativeKernel } from '../services/kernel';
import { pwaStore } from '../services/pwaStore';
import { realtimeClient } from '../services/realtimeClient';
import { remoteBridge, type RemoteBridgeState } from '../services/remoteBridge';
import { timerService } from '../services/timerService';
import { workflowService } from '../services/workflowService';
import { AgentConsentOverlay } from './shell/AgentConsentOverlay';
import { SessionLockScreen } from './shell/SessionLockScreen';
import type {
  AppId,
  ContinuityTarget,
  OsNotificationItem,
  PublicUser,
  RecentFileEntry,
  SnapPreviewZone,
  SystemInfo,
  ToastItem,
  UserSettings,
  VfsEntry,
  WindowState,
  WindowThumbnail,
  WrappedPwaPackage,
} from '../types/os';
import { OsConfirmDialog, OsPromptDialog, type OsConfirmConfig, type OsPromptConfig } from './OsDialog';
import { VectorWallpaper } from './VectorWallpaper';
import { WindowFrame } from './WindowFrame';
import { AppContextMenu, AppDetailsModal, type AppMenuTarget } from './shell/AppContextMenu';
import { AppLauncher } from './shell/AppLauncher';
import { ClipboardModal } from './shell/ClipboardModal';
import { CommandPalette } from './shell/CommandPalette';
import { DesktopGrid } from './shell/DesktopGrid';
import { Dock } from './shell/Dock';
import { OfflineIndicator } from './shell/OfflineIndicator';
import { ShortcutsModal } from './shell/ShortcutsModal';
import { SnapPreviewGhost } from './shell/SnapPreviewGhost';
import { StageManagerRail } from './shell/StageManagerRail';
import { TopBar } from './shell/TopBar';
import { type MacMenuId } from './shell/MacMenuBar';
import { WindowSwitcher } from './shell/WindowSwitcher';
import { DesktopWidgetsLayer } from './widgets/DesktopWidgets';
import { WidgetGalleryModal } from './widgets/WidgetGalleryModal';
import { DesktopShellLayout, MobileShell, TabletShell } from './shells';

interface DesktopShellProps {
  user: PublicUser;
  settings: UserSettings;
  systemInfo: SystemInfo | null;
  updateSettings: (patch: Partial<UserSettings>) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export const DesktopShell: React.FC<DesktopShellProps> = ({
  user,
  settings,
  systemInfo,
  updateSettings,
  onSignOut,
}) => {
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [notifications, setNotifications] = useState<OsNotificationItem[]>([]);
  const [recentFiles, setRecentFiles] = useState<RecentFileEntry[]>(() => loadRecentFiles(user.id));
  const [clock, setClock] = useState(() => new Date());
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [installPrompt, setInstallPrompt] = useState<any>(null);

  // Overlays & menus
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [launcherOpen, setLauncherOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [clockOpen, setClockOpen] = useState(false);
  const [controlOpen, setControlOpen] = useState(false);
  const [weatherOpen, setWeatherOpen] = useState(false);
  const [activeMenu, setActiveMenu] = useState<MacMenuId>(null);
  useEffect(() => {
    const onHumanInput = () => {
      const s = agentBroker.getState();
      if (s.status === 'active' && s.activeSession?.scope === 'control') {
        agentBroker.pauseSession('User input detected');
      }
    };
    window.addEventListener('pointerdown', onHumanInput, { passive: true, capture: true });
    window.addEventListener('keydown', onHumanInput, { passive: true, capture: true });
    return () => {
      window.removeEventListener('pointerdown', onHumanInput, { capture: true });
      window.removeEventListener('keydown', onHumanInput, { capture: true });
    };
  }, []);

  const [aboutOpen, setAboutOpen] = useState(false);
  const [clipboardOpen, setClipboardOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);
  const [dockMenu, setDockMenu] = useState<AppMenuTarget | null>(null);
  const [appMenu, setAppMenu] = useState<AppMenuTarget | null>(null);
  const [appDetailsId, setAppDetailsId] = useState<AppId | null>(null);
  const [switcherState, setSwitcherState] = useState<{ open: boolean; order: string[]; index: number }>({
    open: false,
    order: [],
    index: 0,
  });
  const [thumbnails, setThumbnails] = useState<Record<string, WindowThumbnail | null>>({});

  // Desktop VFS state
  const [desktopEntries, setDesktopEntries] = useState<VfsEntry[]>([]);
  const [selectedDesktopPath, setSelectedDesktopPath] = useState<string | null>(null);
  const [desktopMenu, setDesktopMenu] = useState<{ x: number; y: number; entry?: VfsEntry } | null>(null);
  const [globalDropActive, setGlobalDropActive] = useState(false);
  const [promptConfig, setPromptConfig] = useState<OsPromptConfig | null>(null);
  const [confirmConfig, setConfirmConfig] = useState<OsConfirmConfig | null>(null);
  const [remoteState, setRemoteState] = useState<RemoteBridgeState>(() => remoteBridge.getState());
  const [hoverSnapZone, setHoverSnapZone] = useState<SnapPreviewZone>(null);
  const [widgetsOpen, setWidgetsOpen] = useState(false);
  const [trashCount, setTrashCount] = useState(0);
  const [wrappedApps, setWrappedApps] = useState<WrappedPwaPackage[]>(() => pwaStore.list());
  const [minimizingIds, setMinimizingIds] = useState<Record<string, boolean>>({});
  const [restoringIds, setRestoringIds] = useState<Record<string, boolean>>({});
  const [closingIds, setClosingIds] = useState<Record<string, boolean>>({});
  const [sessionLocked, setSessionLocked] = useState(() => agentBroker.getState().sessionLocked);
  const [bounceAppId, setBounceAppId] = useState<AppId | null>(null);
  const [tabletSplitActive, setTabletSplitActive] = useState(false);
  const prevMinimizedRef = useRef<Record<string, boolean>>({});
  const lastActivityRef = useRef<number>(Date.now());

  useEffect(() => {
    return agentBroker.subscribe(() => setSessionLocked(agentBroker.getState().sessionLocked));
  }, []);

  useEffect(() => {
    if (settings.agentSecurity) {
      agentBroker.setPolicy(settings.agentSecurity);
    }
  }, [settings.agentSecurity]);

  const [activePowerProfile, setActivePowerProfile] = useState(() => nativeKernel.getPowerProfile());

  useEffect(() => {
    return nativeKernel.subscribe(() => setActivePowerProfile(nativeKernel.getPowerProfile()));
  }, []);

  useEffect(() => {
    if (settings.powerProfile) {
      nativeKernel.setPowerProfile(settings.powerProfile);
    }
  }, [settings.powerProfile]);

  useEffect(() => {
    batteryService.configureAutoEco(
      settings.autoEcoEnabled !== false,
      settings.autoEcoThresholdPercent ?? 20,
      {
        autoRestoreOnAC: settings.autoRestoreBalancedOnAC !== false,
        autoHibernateIdle: settings.ecoAutoHibernateIdle !== false,
      }
    );
  }, [
    settings.autoEcoEnabled,
    settings.autoEcoThresholdPercent,
    settings.autoRestoreBalancedOnAC,
    settings.ecoAutoHibernateIdle,
  ]);

  useEffect(() => {
    const mins = settings.agentSecurity?.autoLockMinutes ?? 0;
    if (!mins || mins <= 0) return;
    const markActive = () => {
      lastActivityRef.current = Date.now();
    };
    window.addEventListener('pointerdown', markActive, { passive: true });
    window.addEventListener('keydown', markActive, { passive: true });
    const timer = window.setInterval(() => {
      if (!agentBroker.getState().sessionLocked && Date.now() - lastActivityRef.current >= mins * 60_000) {
        agentBroker.lockSession(`Idle for ${mins} minutes`);
      }
    }, 15_000);
    return () => {
      window.removeEventListener('pointerdown', markActive);
      window.removeEventListener('keydown', markActive);
      window.clearInterval(timer);
    };
  }, [settings.agentSecurity?.autoLockMinutes]);

  const switcherOpenRef = useRef(switcherState.open);
  const toastTimersRef = useRef<number[]>([]);
  const dragDepthRef = useRef(0);
  const windowsLatestRef = useRef<ReturnType<typeof useWindowManager>['windows']>([]);
  const focusedLatestRef = useRef<string | null>(null);
  const settingsLatestRef = useRef(settings);
  settingsLatestRef.current = settings;

  useEffect(() => {
    switcherOpenRef.current = switcherState.open;
  }, [switcherState.open]);

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const id of timers) window.clearTimeout(id);
      timers.length = 0;
    };
  }, []);

  const announce = useCallback((text: string) => setAnnouncement(text), []);

  const notify = useCallback((message: string, tone: ToastItem['tone'] = 'info', appId: AppId = 'settings') => {
    const dnd = Boolean(settingsLatestRef.current.doNotDisturb);
    if (!dnd || tone === 'error') {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
      const timer = window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3600);
      toastTimersRef.current.push(timer);
    }

    const activeWin = windowsLatestRef.current.find((w) => w.id === focusedLatestRef.current && !w.minimized);
    const appIsFocused = activeWin?.appId === appId;
    const def = APP_MAP[appId];
    setNotifications((prev) =>
      appendOsNotification(
        prev,
        { appId, title: def?.name || 'System', message, tone },
        appIsFocused
      )
    );
  }, []);

  const playSound = useCallback(
    (kind: SoundKind) => {
      if (settings.doNotDisturb && kind === 'notify') return;
      playOsSound(kind, settings);
    },
    [settings]
  );

  const recordRecent = useCallback(
    (path: string, appId: AppId) => {
      setRecentFiles(recordRecentFile(user.id, { path, appId }));
    },
    [user.id]
  );

  const handleAppFocused = useCallback((appId: AppId) => {
    setNotifications((prev) => markAppNotificationsRead(prev, appId));
  }, []);

  const wm = useWindowManager({
    userId: user.id,
    settings,
    workspaceRef,
    onAppFocused: handleAppFocused,
    onRecordRecent: recordRecent,
    onNotify: notify,
    onAnnounce: announce,
  });

  windowsLatestRef.current = wm.windows;
  focusedLatestRef.current = wm.focusedId;

  const closeOverlays = useCallback(() => {
    setLauncherOpen(false);
    setPaletteOpen(false);
    setUserMenuOpen(false);
    setNotifOpen(false);
    setClockOpen(false);
    setControlOpen(false);
    setWeatherOpen(false);
    setActiveMenu(null);
    setDockMenu(null);
    setAppMenu(null);
    setDesktopMenu(null);
  }, []);

  const togglePinApp = useCallback(
    (appId: AppId) => {
      const pinned = settings.pinnedApps.includes(appId)
        ? settings.pinnedApps.filter((id) => id !== appId)
        : [...settings.pinnedApps, appId];
      void updateSettings({ pinnedApps: pinned });
    },
    [settings.pinnedApps, updateSettings]
  );

  const openApp = useCallback(
    (appId: AppId, args?: Parameters<typeof wm.openApp>[1], opts?: Parameters<typeof wm.openApp>[2]) => {
      closeOverlays();
      setBounceAppId(appId);
      window.setTimeout(() => setBounceAppId((cur) => (cur === appId ? null : cur)), 680);
      wm.openApp(appId, args, opts);
    },
    [closeOverlays, wm]
  );

  const handleAnimatedMinimize = useCallback(
    (id: string) => {
      if (wm.layoutMode === 'mobile' || settings.reducedMotion) {
        wm.minimizeWindow(id);
        return;
      }
      setMinimizingIds((prev) => ({ ...prev, [id]: true }));
      window.setTimeout(() => {
        wm.minimizeWindow(id);
        setMinimizingIds((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }, 240);
    },
    [settings.reducedMotion, wm]
  );

  const handleAnimatedClose = useCallback(
    (id: string) => {
      if (settings.reducedMotion || settings.windowAnimation === 'instant') {
        wm.closeWindow(id);
        return;
      }
      setClosingIds((prev) => {
        if (prev[id]) return prev;
        return { ...prev, [id]: true };
      });
      const ecoDowngrade =
        settings.ecoAutoMinimalMotion !== false && nativeKernel.getPowerProfile() === 'eco';
      const preferred = settings.windowCloseAnimation || 'genie';
      const useGenie = wm.layoutMode !== 'mobile' && !ecoDowngrade && preferred === 'genie';
      const delayMs = useGenie ? 295 : 200;
      window.setTimeout(() => {
        wm.closeWindow(id);
        setClosingIds((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }, delayMs);
    },
    [
      settings.ecoAutoMinimalMotion,
      settings.reducedMotion,
      settings.windowAnimation,
      settings.windowCloseAnimation,
      wm,
    ]
  );

  // Sync open windows into the nOS Kernel PCB table & trigger genie restore animations
  useEffect(() => {
    nativeKernel.syncWindowProcesses(
      wm.windows.map((w) => ({ id: w.id, appId: w.appId, title: w.title, minimized: w.minimized }))
    );
    const prevMap = prevMinimizedRef.current;
    const newlyRestored: string[] = [];
    for (const w of wm.windows) {
      if (prevMap[w.id] && !w.minimized) newlyRestored.push(w.id);
    }
    const nextMap: Record<string, boolean> = {};
    for (const w of wm.windows) nextMap[w.id] = w.minimized;
    prevMinimizedRef.current = nextMap;

    if (newlyRestored.length > 0 && !settings.reducedMotion) {
      setRestoringIds((prev) => {
        const copy = { ...prev };
        for (const id of newlyRestored) copy[id] = true;
        return copy;
      });
      window.setTimeout(() => {
        setRestoringIds((prev) => {
          const copy = { ...prev };
          for (const id of newlyRestored) delete copy[id];
          return copy;
        });
      }, 320);
    }
  }, [wm.windows, settings.reducedMotion]);

  // Track live Trash count and installed wrapped PWAs
  useEffect(() => {
    const syncTrash = () => {
      vfsListTrash()
        .then((items) => setTrashCount(items.length))
        .catch(() => {});
    };
    syncTrash();
    const onVfsChanged = () => syncTrash();
    window.addEventListener('nos:vfs-changed', onVfsChanged);
    const unsubPwa = pwaStore.subscribe(() => setWrappedApps(pwaStore.list()));
    return () => {
      window.removeEventListener('nos:vfs-changed', onVfsChanged);
      unsubPwa();
    };
  }, []);

  const applyThemeSettings = useCallback(
    async (patch: Partial<UserSettings>) => {
      if (patch.theme || patch.glassMode || patch.wallpaper) {
        runViewTransition(() => {
          void updateSettings(patch);
        }, settings.reducedMotion);
      } else {
        await updateSettings(patch);
      }
    },
    [settings.reducedMotion, updateSettings]
  );

  useEffect(() => {
    setRecentFiles(loadRecentFiles(user.id));
    nativeKernel.updateStatus('authd', 'running', `@${user.username} (${user.role})`);
    void workflowService.init(user.id, notify);
  }, [user.id, user.username, user.role, notify]);

  useEffect(() => {
    const light = isLightTheme(settings.theme);
    const root = document.documentElement;
    root.setAttribute('data-theme', settings.theme);
    root.setAttribute('data-scheme', light ? 'light' : 'dark');
    root.classList.toggle('dark', !light);
    root.style.colorScheme = light ? 'light' : 'dark';
    root.setAttribute('data-glass', settings.glassMode);
    root.setAttribute('data-shell-profile', settings.shellProfile || 'hybrid');
    root.setAttribute('data-continuity', settings.continuityTarget || 'desktop');
    root.setAttribute('data-physics', settings.physicsPreset || 'expressive');
    root.setAttribute('data-expression', settings.motionExpression || 'expressive');
    root.setAttribute('data-emotion', settings.motionEmotion || 'focused');
    root.setAttribute('data-runtime-env', detectRuntimeEnvironment());
    root.classList.toggle('nos-reduced-motion', Boolean(settings.reducedMotion));

    const clampedBlur = clampBackdropBlur(settings.backdropBlurPx);
    const ecoBlurCap =
      activePowerProfile === 'eco' && settings.ecoReduceBlur !== false ? 8 : undefined;
    const effectiveBlur =
      ecoBlurCap !== undefined
        ? Math.min(clampedBlur ?? 18, ecoBlurCap)
        : clampedBlur;
    if (effectiveBlur !== undefined) {
      document.documentElement.style.setProperty('--nos-blur', `${effectiveBlur}px`);
    } else {
      document.documentElement.style.removeProperty('--nos-blur');
    }

    // Continuous Glass Transparency / Opacity slider override (Clear 72% / Smooth 88% / Solid 97%)
    const rootStyle = document.documentElement.style;
    if (typeof settings.glassOpacity === 'number' && Number.isFinite(settings.glassOpacity)) {
      const alpha = Math.max(0.35, Math.min(1, settings.glassOpacity / 100));
      const windowStrongAlpha = Math.min(0.99, alpha + (1 - alpha) * 0.48);
      const menuStrongAlpha = Math.max(0.88, Math.min(0.99, alpha + (1 - alpha) * 0.62));
      rootStyle.setProperty('--nos-window-alpha', alpha.toFixed(2));
      rootStyle.setProperty('--nos-window-strong-alpha', windowStrongAlpha.toFixed(2));
      rootStyle.setProperty('--nos-glass-alpha', alpha.toFixed(2));
      rootStyle.setProperty('--nos-glass-strong-alpha', menuStrongAlpha.toFixed(2));
    } else {
      rootStyle.removeProperty('--nos-window-alpha');
      rootStyle.removeProperty('--nos-window-strong-alpha');
      rootStyle.removeProperty('--nos-glass-alpha');
      rootStyle.removeProperty('--nos-glass-strong-alpha');
    }

    // Motion Physics, Emotion, Expression & Speed CSS vars
    const exprVars = computeMotionSystemVars({
      presetId: settings.physicsPreset || 'expressive',
      expression: settings.motionExpression || 'expressive',
      emotion: settings.motionEmotion || 'focused',
      speed: settings.motionSpeed ?? 1,
      reducedMotion: Boolean(settings.reducedMotion),
    });
    for (const [k, v] of Object.entries(exprVars)) {
      rootStyle.setProperty(k, v);
    }

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', THEME_META_COLORS[settings.theme] || '#070b14');
    }

    // Display brightness dimming (max ~52% dark dim at brightness 40%)
    const brightness = Math.min(100, Math.max(40, settings.brightness ?? 100));
    const dimAlpha = ((100 - brightness) / 60) * 0.52;
    document.documentElement.style.setProperty('--nos-dim-alpha', dimAlpha.toFixed(3));

    // Night Light warm amber overlay
    const nightOn = Boolean(settings.nightLight);
    const nightStrength = Math.min(100, Math.max(0, settings.nightLightStrength ?? 45));
    const nightAlpha = nightOn ? (nightStrength / 100) * 0.28 : 0;
    document.documentElement.style.setProperty('--nos-night-alpha', nightAlpha.toFixed(3));

    // UI Scale, XS–XXL Font Scale & Per-App Typography
    const scale = Math.min(1.25, Math.max(0.88, (settings.uiScale ?? 100) / 100));
    const fontScale = resolveFontScale(settings.fontSizePreset, 100);
    document.documentElement.style.setProperty('--nos-ui-scale', scale.toFixed(2));
    document.documentElement.style.setProperty('--nos-font-scale', fontScale.toFixed(3));
    document.documentElement.style.setProperty('--nos-terminal-font', `${settings.appFontSizes?.terminal ?? 12}px`);
    document.documentElement.style.setProperty('--nos-editor-font', `${settings.appFontSizes?.editor ?? 13}px`);
    document.documentElement.style.setProperty('--nos-reader-font', `${settings.appFontSizes?.reader ?? 14}px`);
    document.documentElement.classList.toggle(
      'nos-ui-scaled',
      Math.abs(scale - 1) > 0.005 || Math.abs(fontScale - 1) > 0.005
    );
    document.documentElement.classList.toggle('nos-high-contrast', Boolean(settings.accessibility?.highContrast));
    document.documentElement.classList.toggle('nos-large-text', Boolean(settings.accessibility?.largeText));
    document.documentElement.classList.toggle('nos-bold-text', Boolean(settings.accessibility?.boldText));
    document.documentElement.classList.toggle('nos-focus-topbar', Boolean(settings.focusTopBar));
    document.documentElement.classList.toggle(
      'nos-dock-collapsed',
      typeof window !== 'undefined' && window.innerWidth >= 768 && Boolean(settings.dockAutoCollapse)
    );

    // Pointer & Keyboard Focus preferences
    document.documentElement.setAttribute('data-pointer', settings.mouse?.pointerSize || 'normal');
    document.documentElement.setAttribute(
      'data-focus-ring',
      settings.keyboard?.focusOutline === false ? 'off' : 'on'
    );

    // Printer output classes & dynamic @page rule
    document.body.classList.toggle('nos-print-grayscale', settings.printer?.colorMode === 'grayscale');
    document.body.classList.toggle('nos-print-bg', Boolean(settings.printer?.includeBackground));
    const pageStyleId = 'nos-dynamic-page-rule';
    let pageStyle = document.getElementById(pageStyleId) as HTMLStyleElement | null;
    if (!pageStyle) {
      pageStyle = document.createElement('style');
      pageStyle.id = pageStyleId;
      document.head.appendChild(pageStyle);
    }
    const paper = settings.printer?.paperSize || 'A4';
    const orient = settings.printer?.orientation || 'portrait';
    pageStyle.textContent = `@media print { @page { size: ${paper} ${orient}; margin: 12mm; } }`;
  }, [
    settings.theme,
    settings.glassMode,
    settings.glassOpacity,
    settings.physicsPreset,
    settings.motionExpression,
    settings.motionEmotion,
    settings.motionSpeed,
    settings.reducedMotion,
    settings.backdropBlurPx,
    settings.ecoReduceBlur,
    activePowerProfile,
    settings.brightness,
    settings.nightLight,
    settings.nightLightStrength,
    settings.uiScale,
    settings.fontSizePreset,
    settings.appFontSizes,
    settings.focusTopBar,
    settings.dockAutoCollapse,
    settings.accessibility,
    settings.mouse?.pointerSize,
    settings.keyboard?.focusOutline,
    settings.printer,
    settings.shellProfile,
    settings.continuityTarget,
  ]);

  // Unified Color Tokenization & Dynamic Seed Application across all 9 themes
  useEffect(() => {
    const rootStyle = document.documentElement.style;
    const mode = settings.seedMode || 'theme';
    const highContrast = Boolean(settings.accessibility?.highContrast);
    const emotion = settings.motionEmotion || 'focused';
    let cancelled = false;

    const applyTokens = (seedHex?: string) => {
      const tokens = buildSystemColorTokens({
        theme: settings.theme,
        seedHex,
        highContrast,
        emotion,
      });
      for (const [k, v] of Object.entries(tokens.cssVars)) {
        rootStyle.setProperty(k, v);
      }
    };

    if (mode === 'theme') {
      applyTokens(undefined);
      return;
    }

    if (mode === 'custom' && settings.seedColor) {
      applyTokens(settings.seedColor);
      return;
    }

    void extractSeedFromWallpaper(settings.wallpaper, settings.theme).then((palette) => {
      if (!cancelled) applyTokens(palette.seedHex);
    });

    return () => {
      cancelled = true;
    };
  }, [
    settings.seedMode,
    settings.seedColor,
    settings.wallpaper,
    settings.theme,
    settings.accessibility?.highContrast,
    settings.motionEmotion,
  ]);

  // Connect authenticated WebSocket hub & remote mirroring bridge
  useEffect(() => {
    remoteBridge.ensureListening();
    realtimeClient.connect();
    const unsubRemote = remoteBridge.subscribe(() => {
      setRemoteState(remoteBridge.getState());
    });
    const unsubFrames = realtimeClient.onFrame((frame) => {
      const type = String(frame.type || '');
      if (type === 'rtc:offer') {
        const caller = String(frame.fromDisplayName || 'Someone');
        const kind = frame.callKind === 'video' ? 'video' : 'audio';
        if (!settingsLatestRef.current.doNotDisturb) {
          playOsSound('notify', settingsLatestRef.current);
        }
        notify(`Incoming ${kind} call from ${caller}`, 'info', 'messenger');
      } else if (type === 'remote:incoming-request') {
        const guest = String(frame.guestDisplayName || 'Guest');
        if (!settingsLatestRef.current.doNotDisturb) {
          playOsSound('notify', settingsLatestRef.current);
        }
        notify(`${guest} requested remote access to your workspace`, 'warning', 'remote');
      }
    });
    return () => {
      unsubRemote();
      unsubFrames();
      realtimeClient.disconnect();
    };
  }, [notify]);

  // Execute validated remote workspace intents when host is actively sharing in control mode
  useEffect(() => {
    remoteBridge.setInputHandler((input) => {
      if (!input.windowId) return;
      if (input.kind === 'focus') wm.focusWindow(input.windowId);
      else if (input.kind === 'minimize') wm.minimizeWindow(input.windowId);
      else if (input.kind === 'maximize') wm.toggleMaximize(input.windowId);
      else if (input.kind === 'close') wm.closeWindow(input.windowId);
    });
    return () => remoteBridge.setInputHandler(null);
  }, [wm]);

  // Publish scaled workspace snapshots while actively hosting a remote access session
  useEffect(() => {
    if (remoteState.role !== 'host' || remoteState.status !== 'active') return;
    const rect = workspaceRef.current?.getBoundingClientRect();
    const workspaceWidth = Math.max(320, Math.round(rect?.width || 1280));
    const workspaceHeight = Math.max(240, Math.round(rect?.height || 720));
    remoteBridge.publishSnapshot({
      workspaceWidth,
      workspaceHeight,
      theme: settings.theme,
      windows: wm.windows.map((w) => ({
        id: w.id,
        appId: w.appId,
        title: w.title,
        x: w.x,
        y: w.y,
        width: w.width,
        height: w.height,
        zIndex: w.zIndex,
        minimized: w.minimized,
        maximized: w.maximized,
        snapped: w.snapped,
        focused: wm.focusedId === w.id,
      })),
    });
  }, [remoteState.role, remoteState.status, wm.windows, wm.focusedId, settings.theme]);

  // Listen for timer/alarm triggers from timerd service
  useEffect(() => {
    return timerService.onTrigger((ev) => {
      if (!settings.doNotDisturb) playOsSound('notify', settings);
      notify(
        ev.kind === 'countdown' ? `Timer complete: ${ev.label}` : `Alarm: ${ev.label}`,
        'success',
        'settings'
      );
      announce(ev.label);
    });
  }, [announce, notify, settings]);

  // Capture copy events inside nOS into clipboardd history
  useEffect(() => {
    const onCopy = () => {
      const sel = window.getSelection()?.toString();
      if (sel && sel.trim()) {
        clipboardService.recordText(sel, wm.focusedWindow?.title || 'Selection');
      }
    };
    window.addEventListener('copy', onCopy);
    return () => window.removeEventListener('copy', onCopy);
  }, [wm.focusedWindow]);

  // Live Desktop VFS watcher (home:/Desktop)
  const refreshDesktop = useCallback(async () => {
    try {
      setDesktopEntries(await vfsList('home:/Desktop'));
    } catch {
      try {
        await vfsMkdir('home:/Desktop');
        setDesktopEntries(await vfsList('home:/Desktop'));
      } catch {
        setDesktopEntries([]);
      }
    }
  }, []);

  useEffect(() => {
    void refreshDesktop();
    const onChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ path?: string }>).detail;
      if (!detail?.path || detail.path.startsWith('home:/Desktop')) {
        void refreshDesktop();
      }
    };
    window.addEventListener('nos:vfs-changed', onChanged);
    return () => window.removeEventListener('nos:vfs-changed', onChanged);
  }, [refreshDesktop, user.id]);

  // Clock, online, and PWA install prompt listeners
  useEffect(() => {
    const ms = settings.locale?.showSeconds ? 1000 : 10_000;
    const timer = setInterval(() => setClock(new Date()), ms);
    return () => clearInterval(timer);
  }, [settings.locale?.showSeconds]);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const onInstalled = () => {
      setInstallPrompt(null);
      notify('nOS installed to your device.', 'success');
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [notify]);

  // PWA Launch Handlers: shortcuts (?open=), protocol (?uri=web+nos:...), share target (?title=&text=&url=), and file launchQueue
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const intent = readPwaLaunchIntent(window.location.search);
    const uriParam = params.get('uri');
    const shareTitle = params.get('title');
    const shareText = params.get('text');
    const shareUrl = params.get('url');
    let consumed = false;

    if (intent?.appId) {
      openApp(intent.appId, intent.args);
      consumed = true;
    }

    if (uriParam && !intent?.appId) {
      notify(`Handled protocol link: ${uriParam}`, 'info', 'settings');
      consumed = true;
    }

    if (shareTitle || shareText || shareUrl) {
      const payload = [shareTitle, shareText, shareUrl].filter(Boolean).join('\n');
      clipboardService.recordText(payload, 'Shared to nOS');
      notify('Received shared content in clipboard history.', 'success', intent?.appId || 'textpad');
      consumed = true;
    }

    if (consumed) {
      window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
    }

    const winWithQueue = window as unknown as {
      launchQueue?: {
        setConsumer: (cb: (params: { files?: Array<{ getFile: () => Promise<File> }> }) => void) => void;
      };
    };
    if (winWithQueue.launchQueue?.setConsumer) {
      winWithQueue.launchQueue.setConsumer((launchParams) => {
        const handles = launchParams.files || [];
        if (handles.length === 0) return;
        void (async () => {
          for (const handle of handles) {
            try {
              const file = await handle.getFile();
              const buf = await file.arrayBuffer();
              const decision = await antivirusService.scanIncomingPayload(
                file.name,
                buf,
                'launchQueue',
                'home:/Documents'
              );
              if (!decision.allowed) {
                playSound('error');
                notify(
                  `File Shield quarantined "${file.name}" (${decision.scan.riskLevel.toUpperCase()}).`,
                  'error',
                  'security'
                );
                continue;
              }
              const dest = joinVfsPath('home:/Documents', file.name);
              await vfsWriteBuffer(dest, buf);
              if (decision.warned) {
                notify(`Opened "${file.name}" with low/medium heuristic warning.`, 'warning', 'security');
              }
              const appId = findAppForFile(file.name);
              recordRecent(dest, appId);
              openApp(appId, { path: dest });
            } catch (err) {
              notify(err instanceof Error ? err.message : 'Could not open launched file.', 'error', 'files');
            }
          }
        })();
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const triggerInstall = async () => {
    if (installPrompt) {
      installPrompt.prompt();
      await installPrompt.userChoice.catch(() => {});
      setInstallPrompt(null);
    } else {
      setIosGuideOpen(true);
    }
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setLauncherOpen(false);
        setControlOpen(false);
        setWeatherOpen(false);
        setActiveMenu(null);
        setNotifOpen(false);
        setClockOpen(false);
        setUserMenuOpen(false);
        setPaletteOpen((v) => !v);
        setPaletteQuery('');
        return;
      }
      if ((e.metaKey || e.ctrlKey) && (e.key === '/' || e.key === '?')) {
        e.preventDefault();
        closeOverlays();
        setShortcutsOpen((v) => !v);
        return;
      }
      if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key === '?') {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName?.toUpperCase();
        const isEditable =
          tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target?.isContentEditable);
        if (!isEditable) {
          e.preventDefault();
          closeOverlays();
          setShortcutsOpen((v) => !v);
          return;
        }
      }
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        openApp('settings');
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        setClipboardOpen((v) => !v);
        return;
      }
      if ((e.ctrlKey && e.shiftKey && e.key === 'Escape') || (e.altKey && e.shiftKey && e.key.toLowerCase() === 'm')) {
        e.preventDefault();
        openApp('taskmgr');
        return;
      }
      if (e.altKey && e.key === 'Tab') {
        const curWindows = wm.windowsRef.current;
        if (curWindows.length === 0) return;
        e.preventDefault();
        if (!switcherOpenRef.current) {
          const order = getMruWindowIds(curWindows);
          const grabs: Record<string, WindowThumbnail | null> = {};
          for (const id of order) {
            grabs[id] = captureWindowThumbnail(id);
          }
          setThumbnails(grabs);
          const nextIdx = order.length > 1 ? (e.shiftKey ? order.length - 1 : 1) : 0;
          setSwitcherState({ open: true, order, index: nextIdx });
          return;
        }
        setSwitcherState((prev) => {
          const delta = e.shiftKey ? -1 : 1;
          const nextIdx = (prev.index + delta + prev.order.length) % prev.order.length;
          return { ...prev, index: nextIdx };
        });
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        setSwitcherState((prev) => {
          if (!prev.open) return prev;
          e.preventDefault();
          const delta = e.key === 'ArrowRight' ? 1 : -1;
          const nextIdx = (prev.index + delta + prev.order.length) % prev.order.length;
          return { ...prev, index: nextIdx };
        });
      }
      if (e.key === 'Escape') {
        closeOverlays();
        setClipboardOpen(false);
        setShortcutsOpen(false);
        setAboutOpen(false);
        setIosGuideOpen(false);
        setSwitcherState({ open: false, order: [], index: 0 });
        return;
      }
      const isAltGraph = e.getModifierState?.('AltGraph') || (e.altKey && e.ctrlKey);
      if (isAltGraph) return;
      if (e.altKey && e.shiftKey && e.key.toLowerCase() === 't') {
        e.preventDefault();
        wm.tileVisibleWindows();
        return;
      }
      if (e.altKey && e.shiftKey && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        wm.resetAllBounds();
        notify('All window bounds reset.', 'info');
        return;
      }
      if (e.altKey && e.shiftKey && wm.layoutMode !== 'mobile') {
        const digitMatch = /^Digit([1-4])$/.exec(e.code || '');
        if (digitMatch) {
          e.preventDefault();
          wm.switchWorkspace(Number(digitMatch[1]));
          return;
        }
      }
      if (e.altKey && e.shiftKey && e.key.toLowerCase() === 'n' && wm.focusedWindow) {
        e.preventDefault();
        openApp(wm.focusedWindow.appId, undefined, { forceNewWindow: true });
        return;
      }
      if (e.altKey && !e.shiftKey && wm.focusedWindow && wm.layoutMode !== 'mobile') {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          wm.snapWindow(wm.focusedWindow.id, 'left');
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          wm.snapWindow(wm.focusedWindow.id, 'right');
        } else if (e.key === '1') {
          e.preventDefault();
          wm.snapWindow(wm.focusedWindow.id, 'top-left');
        } else if (e.key === '2') {
          e.preventDefault();
          wm.snapWindow(wm.focusedWindow.id, 'top-right');
        } else if (e.key === '3') {
          e.preventDefault();
          wm.snapWindow(wm.focusedWindow.id, 'bottom-left');
        } else if (e.key === '4') {
          e.preventDefault();
          wm.snapWindow(wm.focusedWindow.id, 'bottom-right');
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          wm.toggleMaximize(wm.focusedWindow.id);
        } else if (e.key.toLowerCase() === 'w') {
          e.preventDefault();
          handleAnimatedClose(wm.focusedWindow.id);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        setSwitcherState((prev) => {
          if (!prev.open) return prev;
          const targetId = prev.order[prev.index];
          if (targetId) {
            window.setTimeout(() => wm.focusWindow(targetId), 0);
          }
          return { open: false, order: [], index: 0 };
        });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [closeOverlays, handleAnimatedClose, notify, openApp, wm]);

  // Global host OS drag-and-drop file upload into home:/Documents/
  const handleGlobalDrop = async (files: FileList) => {
    let ok = 0;
    let blocked = 0;
    for (const file of Array.from(files)) {
      if (file.size > 12 * 1024 * 1024) {
        notify(`Skipped "${file.name}" (over 12 MB limit).`, 'warning');
        continue;
      }
      try {
        const buf = await file.arrayBuffer();
        const decision = await antivirusService.scanIncomingPayload(
          file.name,
          buf,
          'drop',
          'home:/Documents'
        );
        if (!decision.allowed) {
          blocked += 1;
          notify(
            `File Shield quarantined "${file.name}" (${decision.scan.riskLevel.toUpperCase()}).`,
            'error',
            'security'
          );
          continue;
        }
        const dest = joinVfsPath('home:/Documents', file.name);
        await vfsWriteBuffer(dest, buf);
        recordRecent(dest, findAppForFile(file.name));
        ok += 1;
        if (decision.warned) {
          notify(`"${file.name}" saved with low/medium heuristic warning.`, 'warning', 'security');
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : `Upload failed for ${file.name}.`, 'error');
      }
    }
    if (blocked > 0 && ok === 0) {
      playSound('error');
    } else if (ok > 0) {
      playSound('sync');
      notify(`Imported ${ok} verified file(s) into home:/Documents/`, 'success', 'files');
    }
  };

  const handleHandoffWindow = useCallback(
    (win: WindowState, target: ContinuityTarget) => {
      continuityService.sendHandoff({
        appId: win.appId,
        title: win.title,
        args: win.args,
        target,
        sourceProfile: settings.shellProfile,
      });
      playSound('sync');
      notify(
        `Super Device handoff ready: "${win.title}" -> ${CONTINUITY_TARGET_LABELS[target]}.`,
        'success',
        'settings'
      );
    },
    [notify, playSound, settings.shellProfile]
  );

  // Desktop VFS helpers
  const openDesktopFolderModal = () => {
    setDesktopMenu(null);
    setPromptConfig({
      title: 'New Desktop Folder',
      description: 'Creates a folder inside home:/Desktop.',
      label: 'Folder Name',
      placeholder: 'Workspaces',
      confirmLabel: 'Create Folder',
      validate: validateEntryName,
      onConfirm: async (name) => {
        await vfsMkdir(joinVfsPath('home:/Desktop', name));
        playSound('open');
        notify(`Created Desktop folder "${name}".`, 'success', 'files');
      },
    });
  };

  const openDesktopFileModal = () => {
    setDesktopMenu(null);
    setPromptConfig({
      title: 'New Desktop File',
      description: 'Creates a file on home:/Desktop and opens it in Textpad.',
      label: 'File Name',
      placeholder: 'notes.md',
      initialValue: 'note.md',
      confirmLabel: 'Create & Edit',
      validate: validateEntryName,
      onConfirm: async (name) => {
        const dest = joinVfsPath('home:/Desktop', name);
        await vfsWriteText(dest, '');
        playSound('open');
        notify(`Created "${name}" on Desktop.`, 'success', 'textpad');
        openApp('textpad', { path: dest });
      },
    });
  };

  const openDesktopEntry = (entry: VfsEntry) => {
    setDesktopMenu(null);
    if (entry.isDirectory) {
      openApp('files', { path: entry.path });
    } else {
      openApp(findAppForFile(entry.name), { path: entry.path });
    }
  };

  const renameDesktopEntry = (entry: VfsEntry) => {
    setDesktopMenu(null);
    setPromptConfig({
      title: `Rename ${entry.isDirectory ? 'Folder' : 'File'}`,
      description: `Desktop item: ${entry.path}`,
      label: 'New Name',
      initialValue: entry.name,
      confirmLabel: 'Rename',
      validate: validateEntryName,
      onConfirm: async (next) => {
        if (next === entry.name) return;
        await vfsRename(entry.path, joinVfsPath(parentVfsPath(entry.path), next));
        notify(`Renamed "${entry.name}" to "${next}".`, 'success', 'files');
      },
    });
  };

  const deleteDesktopEntry = (entry: VfsEntry) => {
    setDesktopMenu(null);
    setConfirmConfig({
      title: `Move "${entry.name}" to Trash?`,
      description: 'You can restore or permanently delete this item from Files → Trash.',
      confirmLabel: 'Move to Trash',
      danger: true,
      onConfirm: async () => {
        await vfsMoveToTrash(entry.path);
        playSound('trash');
        notify(`Moved "${entry.name}" to Trash.`, 'info', 'files');
      },
    });
  };

  const dockApps = useMemo(() => {
    const pinnedSet = new Set<AppId>(settings.pinnedApps);
    const runningIds = wm.windows.map((w) => w.appId);
    const ordered: AppId[] = [...settings.pinnedApps];
    for (const id of runningIds) {
      if (!pinnedSet.has(id)) {
        ordered.push(id);
        pinnedSet.add(id);
      }
    }
    return ordered;
  }, [settings.pinnedApps, wm.windows]);

  const displayTier = useDisplayTier();
  const isMobile = wm.layoutMode === 'mobile';
  const runtimeEnv = useMemo(() => detectRuntimeEnvironment(), []);
  const isStandalone = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(display-mode: standalone)').matches ||
      window.matchMedia?.('(display-mode: window-controls-overlay)').matches ||
      Boolean((navigator as { standalone?: boolean }).standalone)
    );
  }, []);
  useEffect(() => {
    document.documentElement.setAttribute('data-display-tier', displayTier);
    document.documentElement.setAttribute('data-pwa-standalone', isStandalone ? 'true' : 'false');
    document.documentElement.setAttribute('data-density', settings.density || 'default');
  }, [displayTier, isStandalone, settings.density]);
  const activeSnapPreviewZone: SnapPreviewZone = wm.snapPreviewZone || hoverSnapZone;
  const activeSnapPreviewSource: 'drag' | 'hover' = wm.snapPreviewZone ? 'drag' : 'hover';
  const snapOverlayBounds = useMemo(() => {
    if (!activeSnapPreviewZone || isMobile) return null;
    return computeSnapBounds(activeSnapPreviewZone, wm.workspaceSize.width, wm.workspaceSize.height);
  }, [activeSnapPreviewZone, isMobile, wm.workspaceSize.height, wm.workspaceSize.width]);
  const unreadByApp = useMemo(() => getUnreadCountByApp(notifications), [notifications]);
  const totalUnread = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);

  useEffect(() => {
    setNativeAppBadge(totalUnread);
  }, [totalUnread]);
  const iconCellHeight = displayTier === 'ultrawide' || displayTier === 'large-desktop' ? 98 : 92;
  const desktopRows = useMemo(
    () => computeDesktopIconRows(wm.workspaceSize.height, iconCellHeight, 24),
    [wm.workspaceSize.height, iconCellHeight]
  );

  return (
    <div
      className="nos-desktop-root select-none"
      onDragEnter={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          dragDepthRef.current += 1;
          setGlobalDropActive(true);
        }
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDragLeave={() => {
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setGlobalDropActive(false);
      }}
      onDrop={(e) => {
        dragDepthRef.current = 0;
        setGlobalDropActive(false);
        if (e.dataTransfer.files?.length) {
          e.preventDefault();
          void handleGlobalDrop(e.dataTransfer.files);
        }
      }}
      onClick={() => {
        closeOverlays();
        if (selectedDesktopPath) setSelectedDesktopPath(null);
      }}
    >
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      <VectorWallpaper wallpaper={settings.wallpaper} theme={settings.theme} className="nos-no-print" />

      <TopBar
        user={user}
        settings={settings}
        systemInfo={systemInfo}
        online={online}
        isMobile={isMobile}
        focusedWindow={wm.focusedWindow}
        clock={clock}
        notifications={notifications}
        totalUnread={totalUnread}
        installPrompt={installPrompt}
        isStandalone={isStandalone}
        notifOpen={notifOpen}
        userMenuOpen={userMenuOpen}
        clockOpen={clockOpen}
        controlOpen={controlOpen}
        weatherOpen={weatherOpen}
        activeMenu={activeMenu}
        onSelectMenu={(menu) => {
          if (menu) {
            closeOverlays();
            setActiveMenu(menu);
          } else {
            setActiveMenu(null);
          }
        }}
        onToggleControl={() => {
          const next = !controlOpen;
          closeOverlays();
          setControlOpen(next);
        }}
        onToggleNotif={() => {
          const next = !notifOpen;
          closeOverlays();
          setNotifOpen(next);
        }}
        onToggleUserMenu={() => {
          const next = !userMenuOpen;
          closeOverlays();
          setUserMenuOpen(next);
        }}
        onToggleClock={() => {
          const next = !clockOpen;
          closeOverlays();
          setClockOpen(next);
        }}
        onToggleWeather={() => {
          const next = !weatherOpen;
          closeOverlays();
          setWeatherOpen(next);
        }}
        onOpenPalette={() => {
          closeOverlays();
          setPaletteOpen(true);
          setPaletteQuery('');
        }}
        onOpenClipboard={() => {
          closeOverlays();
          setClipboardOpen(true);
        }}
        onOpenShortcuts={() => {
          closeOverlays();
          setShortcutsOpen(true);
        }}
        onTriggerInstall={triggerInstall}
        onNewDesktopFile={openDesktopFileModal}
        onNewDesktopFolder={openDesktopFolderModal}
        onTileWindows={wm.tileVisibleWindows}
        onResetAllBounds={wm.resetAllBounds}
        onSnapWindow={wm.snapWindow}
        onPreviewSnapZone={setHoverSnapZone}
        onMinimizeWindow={handleAnimatedMinimize}
        onToggleMaximize={wm.toggleMaximize}
        onCloseWindow={handleAnimatedClose}
        onOpenApp={openApp}
        onUpdateSettings={applyThemeSettings}
        onSetNotifications={setNotifications}
        onOpenAbout={() => {
          closeOverlays();
          setAboutOpen(true);
        }}
        onNotify={notify}
        onSignOut={async () => {
          setUserMenuOpen(false);
          await onSignOut();
        }}
      />

      <main
        ref={workspaceRef}
        id="nos-workspace"
        role="application"
        aria-label="nOS Desktop Workspace"
        className="nos-workspace"
        onContextMenu={(e) => {
          const target = e.target as HTMLElement;
          if (target.closest('.nos-window') || target.closest('.nos-desktop-item')) return;
          e.preventDefault();
          closeOverlays();
          setDesktopMenu({ x: e.clientX, y: e.clientY });
        }}
      >
        <DesktopGrid
          isMobile={isMobile}
          displayTier={displayTier}
          theme={settings.theme}
          wallpaper={settings.wallpaper}
          desktopRows={desktopRows}
          desktopEntries={desktopEntries}
          selectedDesktopPath={selectedDesktopPath}
          desktopMenu={desktopMenu}
          onSelectPath={setSelectedDesktopPath}
          onSetMenu={setDesktopMenu}
          onOpenApp={openApp}
          onAppContextMenu={(appId, x, y) => {
            setDesktopMenu(null);
            setDockMenu(null);
            setAppMenu({ appId, x, y });
          }}
          onOpenEntry={openDesktopEntry}
          onRenameEntry={renameDesktopEntry}
          onDeleteEntry={deleteDesktopEntry}
          onNewFolder={openDesktopFolderModal}
          onNewFile={openDesktopFileModal}
          wrappedApps={wrappedApps}
          onRefreshDesktop={() => void refreshDesktop()}
          onTileWindows={wm.tileVisibleWindows}
          onOpenWidgets={() => setWidgetsOpen(true)}
        />

        {!isMobile && (
          <DesktopWidgetsLayer
            settings={settings}
            updateSettings={applyThemeSettings}
            openApp={(id, args) => openApp(id, args)}
            onOpenGallery={() => setWidgetsOpen(true)}
          />
        )}

        {!isMobile && settings.stageManagerEnabled && (
          <StageManagerRail
            windows={wm.windows}
            focusedId={wm.focusedId}
            activeWorkspace={wm.activeWorkspace}
            onFocusWindow={wm.focusWindow}
            onMinimizeWindow={handleAnimatedMinimize}
            onCloseWindow={handleAnimatedClose}
            onTileWindows={wm.tileVisibleWindows}
          />
        )}

        {(() => {
          const workspaceWindows = wm.windows.filter(
            (w) => clampWorkspaceIndex(w.workspace) === wm.activeWorkspace && (!w.minimized || minimizingIds[w.id])
          );
          const windowElements = wm.windows.map((win) => {
            if (clampWorkspaceIndex(win.workspace) !== wm.activeWorkspace) return null;
            if (win.minimized && !minimizingIds[win.id]) return null;
            return (
              <WindowFrame
                key={win.id}
                win={win}
                isFocused={wm.focusedId === win.id}
                isMobile={isMobile}
                isInteracting={wm.interactingWindowId === win.id}
                isMinimizing={Boolean(minimizingIds[win.id])}
                isRestoring={Boolean(restoringIds[win.id])}
                isClosing={Boolean(closingIds[win.id])}
                layoutMode={wm.layoutMode}
                user={user}
                settings={settings}
                windowManagerBridge={
                  win.appId === 'taskmgr' || win.appId === 'terminal' ? wm.windowManagerBridge : undefined
                }
                onFocus={wm.focusWindow}
                onStartMove={wm.handleStartMove}
                onStartResize={wm.handleStartResize}
                onOpenApp={openApp}
                onSnap={wm.snapWindow}
                onMoveToWorkspace={wm.moveWindowToWorkspace}
                onHandoffWindow={handleHandoffWindow}
                onPreviewSnapZone={setHoverSnapZone}
                onMinimize={handleAnimatedMinimize}
                onToggleMaximize={wm.toggleMaximize}
                onClose={handleAnimatedClose}
                onResetBounds={wm.resetWindowBounds}
                onTileWindows={wm.tileVisibleWindows}
                onTitleChange={wm.setTitle}
                onWindowError={wm.handleWindowError}
                onWindowRecover={wm.handleWindowRecover}
                updateSettings={applyThemeSettings}
                recordRecent={recordRecent}
                notify={notify}
                playSound={playSound}
                onSignOut={onSignOut}
              />
            );
          });

          if (displayTier === 'compact-mobile' || displayTier === 'mobile') {
            return (
              <MobileShell
                activeWindows={workspaceWindows}
                focusedId={wm.focusedId}
                onFocusWindow={wm.focusWindow}
                onShowHome={() => {
                  workspaceWindows.forEach((w) => handleAnimatedMinimize(w.id));
                }}
              >
                {windowElements}
              </MobileShell>
            );
          }

          if (displayTier === 'tablet') {
            return (
              <TabletShell
                activeWindows={workspaceWindows}
                focusedId={wm.focusedId}
                splitActive={tabletSplitActive}
                onFocusWindow={wm.focusWindow}
                onToggleSplit={() => {
                  const next = !tabletSplitActive;
                  setTabletSplitActive(next);
                  if (next && workspaceWindows.length >= 2) {
                    const primary = workspaceWindows.find((w) => w.id === wm.focusedId) || workspaceWindows[0];
                    const secondary = workspaceWindows.find((w) => w.id !== primary.id);
                    wm.snapWindow(primary.id, 'left');
                    if (secondary) wm.snapWindow(secondary.id, 'right');
                  } else if (!next && wm.focusedId) {
                    wm.toggleMaximize(wm.focusedId);
                  }
                }}
              >
                {windowElements}
              </TabletShell>
            );
          }

          return (
            <DesktopShellLayout stageManagerEnabled={Boolean(settings.stageManagerEnabled)}>
              {windowElements}
            </DesktopShellLayout>
          );
        })()}
        {!isMobile && (
          <SnapPreviewGhost
            zone={activeSnapPreviewZone}
            bounds={snapOverlayBounds}
            workspaceWidth={wm.workspaceSize.width}
            workspaceHeight={wm.workspaceSize.height}
            reducedMotion={settings.reducedMotion}
            source={activeSnapPreviewSource}
          />
        )}
        {remoteState.role === 'host' &&
          remoteState.status === 'active' &&
          remoteState.mode === 'control' &&
          remoteState.pointer && (
            <div
              aria-hidden="true"
              style={{
                left: `${remoteState.pointer.x * 100}%`,
                top: `${remoteState.pointer.y * 100}%`,
              }}
              className="pointer-events-none absolute z-[92] -translate-x-1 -translate-y-1 transition-[left,top] duration-75 ease-linear"
            >
              <div
                className={`h-3.5 w-3.5 rounded-full border-2 border-white shadow-md ${
                  remoteState.pointer.clicking ? 'scale-125 bg-amber-400' : 'bg-[var(--nos-primary)]'
                }`}
              />
              <span className="mt-1 inline-block whitespace-nowrap rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-white">
                {remoteState.pointer.label}
              </span>
            </div>
          )}
      </main>

      <AppLauncher
        open={launcherOpen}
        settings={settings}
        recentFiles={recentFiles}
        onOpenApp={openApp}
        onAppContextMenu={(appId, x, y) => {
          setDockMenu(null);
          setDesktopMenu(null);
          setAppMenu({ appId, x, y });
        }}
        onUpdateSettings={applyThemeSettings}
        onOpenPalette={() => {
          setLauncherOpen(false);
          setPaletteOpen(true);
          setPaletteQuery('');
        }}
        onTileWindows={() => {
          setLauncherOpen(false);
          wm.tileVisibleWindows();
        }}
        onCascadeWindows={() => {
          setLauncherOpen(false);
          wm.cascadeAllWindows();
        }}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onClose={() => setLauncherOpen(false)}
      />

      <Dock
        dockApps={dockApps}
        windows={wm.windows}
        focusedWindow={wm.focusedWindow}
        unreadByApp={unreadByApp}
        isMobile={isMobile}
        displayTier={displayTier}
        settings={settings}
        dockMenu={dockMenu}
        trashCount={trashCount}
        bounceAppId={bounceAppId}
        onToggleLauncher={() => {
          const next = !launcherOpen;
          closeOverlays();
          setLauncherOpen(next);
        }}
        onOpenWidgets={() => {
          closeOverlays();
          setWidgetsOpen(true);
        }}
        onOpenTrash={() => openApp('files', { path: 'home:/.Trash' })}
        onHandoffFocused={() => {
          if (!wm.focusedWindow) return;
          const target: ContinuityTarget =
            settings.continuityTarget && settings.continuityTarget !== 'desktop'
              ? settings.continuityTarget
              : 'tablet';
          handleHandoffWindow(wm.focusedWindow, target);
        }}
        onDropToTrash={async (path) => {
          try {
            await vfsMoveToTrash(path);
            const items = await vfsListTrash();
            setTrashCount(items.length);
            void refreshDesktop();
            notify('Moved item to Trash.', 'info', 'files');
          } catch (err) {
            notify(err instanceof Error ? err.message : 'Unable to move to Trash.', 'error', 'files');
          }
        }}
        onOpenApp={openApp}
        onSetDockMenu={(menu) => {
          closeOverlays();
          setDockMenu(menu);
        }}
        onCloseAllOfApp={(appId) => {
          setDockMenu(null);
          wm.closeAllOfApp(appId);
        }}
        onTogglePin={togglePinApp}
        onInspectApp={(appId) => setAppDetailsId(appId)}
      />

      <AppContextMenu
        menu={appMenu}
        windows={wm.windows}
        settings={settings}
        onClose={() => setAppMenu(null)}
        onOpenApp={openApp}
        onTogglePin={togglePinApp}
        onCloseAllOfApp={wm.closeAllOfApp}
        onInspectApp={(appId) => setAppDetailsId(appId)}
      />

      <AppDetailsModal
        appId={appDetailsId}
        windows={wm.windows}
        settings={settings}
        onClose={() => setAppDetailsId(null)}
        onOpenApp={openApp}
        onTogglePin={togglePinApp}
      />

      <WindowSwitcher
        open={switcherState.open}
        order={switcherState.order}
        selectedIndex={switcherState.index}
        windows={wm.windows}
        thumbnails={thumbnails}
        healthMap={wm.healthMap}
        onSelectWindow={(winId) => {
          wm.focusWindow(winId);
          setSwitcherState({ open: false, order: [], index: 0 });
        }}
        onClose={() => setSwitcherState({ open: false, order: [], index: 0 })}
      />

      <CommandPalette
        open={paletteOpen}
        query={paletteQuery}
        recentFiles={recentFiles}
        activeWorkspace={wm.activeWorkspace}
        autoTilingEnabled={Boolean(settings.autoTilingEnabled)}
        shellProfile={settings.shellProfile || 'hybrid'}
        focusedWindow={wm.focusedWindow}
        onQueryChange={setPaletteQuery}
        onClose={() => setPaletteOpen(false)}
        onOpenApp={openApp}
        onSwitchWorkspace={wm.switchWorkspace}
        onToggleAutoTiling={() => void applyThemeSettings({ autoTilingEnabled: !settings.autoTilingEnabled })}
        onSendHandoff={handleHandoffWindow}
        onTileWindows={wm.tileVisibleWindows}
        onResetAllBounds={wm.resetAllBounds}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenClipboard={() => setClipboardOpen(true)}
        onApplyTheme={(patch) => void applyThemeSettings(patch)}
        onNotify={notify}
      />

      <ClipboardModal
        open={clipboardOpen}
        onClose={() => setClipboardOpen(false)}
        onCopied={(msg) => notify(msg, 'success')}
      />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <AgentConsentOverlay />
      <SessionLockScreen
        locked={sessionLocked}
        user={user}
        settings={settings}
        onUnlock={() => {
          lastActivityRef.current = Date.now();
          agentBroker.unlockSession();
        }}
      />

      {aboutOpen && (
        <div
          className="nos-no-print fixed inset-0 z-[100] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
          onClick={() => setAboutOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="About nOS"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="nos-glass-strong nos-panel-enter w-full max-w-sm rounded-3xl p-6 text-center shadow-2xl"
          >
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--nos-primary)] text-[var(--nos-primary-fg)] shadow-lg">
              <svg viewBox="0 0 24 24" className="h-8 w-8" aria-hidden="true">
                <path
                  d="M6.5 17.5v-11l11 11v-11"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <h2 className="mt-3 text-lg font-semibold tracking-tight">nOS Desktop</h2>
            <p className="font-mono-tabular mt-0.5 text-[11px] text-[var(--nos-muted)]">
              Version {systemInfo?.version || NOS_VERSION} · {runtimeEnv} · {displayTier}
            </p>
            <p className="mt-3 text-xs leading-relaxed text-[var(--nos-muted)]">
              Adaptive Samsung AI Fluid desktop operating system with free OpenStreetMap 3D &amp; Satellite maps, macOS-style menu bar, expressive spring physics, and offline-ready PWA shell.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2 text-left text-[11px]">
              <div className="nos-card-surface rounded-xl px-3 py-2">
                <div className="text-[10px] text-[var(--nos-muted)]">Theme</div>
                <div className="font-medium capitalize">{settings.theme} · {settings.glassMode}</div>
              </div>
              <div className="nos-card-surface rounded-xl px-3 py-2">
                <div className="text-[10px] text-[var(--nos-muted)]">Motion</div>
                <div className="font-medium capitalize">{settings.reducedMotion ? 'Reduced' : settings.physicsPreset || 'Expressive'}</div>
              </div>
            </div>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setAboutOpen(false);
                  openApp('settings', { tab: 'runtime' });
                }}
                className="nos-btn flex-1 text-xs"
              >
                System Info
              </button>
              <button
                type="button"
                onClick={() => setAboutOpen(false)}
                className="nos-btn nos-btn-primary flex-1 text-xs"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {globalDropActive && (
        <div className="pointer-events-none fixed inset-0 z-[110] flex items-center justify-center bg-[#060a14]/75 backdrop-blur-md">
          <div className="nos-glass flex flex-col items-center gap-2 rounded-3xl px-10 py-8 text-center">
            <Upload className="h-8 w-8 text-[var(--nos-primary)]" />
            <div className="text-base font-semibold">Drop files to upload to nOS</div>
            <div className="text-xs text-[var(--nos-muted)]">Saved safely into home:/Documents/ (max 12 MB per file)</div>
          </div>
        </div>
      )}

      {iosGuideOpen && (
        <div
          className="nos-no-print fixed inset-0 z-[95] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
          onClick={() => setIosGuideOpen(false)}
        >
          <div onClick={(e) => e.stopPropagation()} className="nos-glass-strong w-full max-w-sm rounded-3xl p-6 text-center">
            <h3 className="text-base font-semibold">Install nOS as an App</h3>
            <p className="mt-2 text-xs leading-relaxed text-[var(--nos-muted)]">
              On desktop Chrome/Edge, click the install icon in the address bar. On Safari (iOS/iPadOS), tap <strong>Share</strong> → <strong>Add to Home Screen</strong>.
            </p>
            <button type="button" onClick={() => setIosGuideOpen(false)} className="nos-btn nos-btn-primary mt-4 w-full">
              Got it
            </button>
          </div>
        </div>
      )}

      {wm.swState.updateReady && (
        <div className="nos-no-print fixed bottom-20 right-4 z-[105] flex items-center gap-3 rounded-2xl border border-amber-400/40 bg-amber-950/90 px-4 py-2.5 text-xs text-amber-50 shadow-2xl backdrop-blur-md">
          <span>New nOS build ready.</span>
          <button
            type="button"
            onClick={applyWaitingSwUpdate}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3 py-1 text-[11px] font-semibold text-amber-950 hover:bg-amber-300"
          >
            <RefreshCw className="h-3 w-3" />
            Refresh
          </button>
        </div>
      )}

      <div className="nos-no-print pointer-events-none fixed right-3 top-12 z-[100] flex flex-col gap-2">
        {toasts.map((toast) => {
          const border =
            toast.tone === 'success'
              ? 'border-emerald-400/40'
              : toast.tone === 'error'
              ? 'border-red-400/40'
              : toast.tone === 'warning'
              ? 'border-amber-400/40'
              : 'border-[var(--nos-border-strong)]';
          return (
            <div key={toast.id} className={`nos-glass-strong pointer-events-auto rounded-xl border ${border} px-3.5 py-2 text-xs shadow-xl`}>
              {toast.message}
            </div>
          );
        })}
      </div>

      <WidgetGalleryModal
        open={widgetsOpen}
        settings={settings}
        updateSettings={applyThemeSettings}
        onClose={() => setWidgetsOpen(false)}
      />
      <OfflineIndicator />
      <OsPromptDialog config={promptConfig} onClose={() => setPromptConfig(null)} />
      <OsConfirmDialog config={confirmConfig} onClose={() => setConfirmConfig(null)} />
      <div className="nos-brightness-overlay nos-no-print" aria-hidden="true" />
      <div className="nos-night-light-overlay nos-no-print" aria-hidden="true" />
    </div>
  );
};
