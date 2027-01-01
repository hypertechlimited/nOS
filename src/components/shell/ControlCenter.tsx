import React, { useEffect, useState } from 'react';
import {
  BellOff,
  Bluetooth,
  Clipboard,
  Download,
  Eye,
  Keyboard,
  Layers,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Moon,
  Music2,
  Pause,
  Play,
  Printer,
  RotateCcw,
  RotateCw,
  Settings,
  SkipBack,
  SkipForward,
  Sparkles,
  Sun,
  Video,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import {
  getNetworkSnapshot,
  requestBluetoothDevice,
  toggleAppFullscreen,
  triggerHaptic,
} from '../../lib/nativeDevices';
import { getThemeMeta, getThemeToggleTarget, isLightTheme, THEME_REGISTRY } from '../../lib/themes';
import { platformHal } from '../../services/hal';
import { nowPlayingService } from '../../services/nowPlayingService';
import type { AppId, GlassMode, ThemeId, UserSettings, WindowLaunchArgs } from '../../types/os';
import { OsSlider } from '../ui/ExpressiveControls';

interface ControlCenterProps {
  open: boolean;
  online: boolean;
  settings: UserSettings;
  installPrompt: any;
  isStandalone?: boolean;
  onUpdateSettings: (patch: Partial<UserSettings>) => Promise<void>;
  onOpenClipboard: () => void;
  onOpenShortcuts: () => void;
  onTriggerInstall: () => void;
  onTileWindows: () => void;
  onResetAllBounds: () => void;
  onOpenApp: (appId: AppId, args?: WindowLaunchArgs) => void;
  onNotify?: (message: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
  onClose: () => void;
}

const GLASS_MODES: Array<{ id: GlassMode; label: string; opacity: number }> = [
  { id: 'clear', label: 'Clear', opacity: 50 },
  { id: 'balanced', label: 'Smooth', opacity: 75 },
  { id: 'solid', label: 'Solid', opacity: 95 },
];

const QUICK_THEME_IDS: ThemeId[] = ['liquid', 'atelier', 'parchment', 'aurora', 'graphite', 'paper'];

export const ControlCenter: React.FC<ControlCenterProps> = ({
  open,
  online,
  settings,
  installPrompt,
  isStandalone = false,
  onUpdateSettings,
  onOpenClipboard,
  onOpenShortcuts,
  onTriggerInstall,
  onTileWindows,
  onResetAllBounds,
  onOpenApp,
  onNotify,
  onClose,
}) => {
  const [wakeLockActive, setWakeLockActive] = useState(() => platformHal.power.isWakeLockActive());
  const [nowPlaying, setNowPlaying] = useState(() => nowPlayingService.getSnapshot());
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() =>
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false
  );
  const [isLandscape, setIsLandscape] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return window.matchMedia?.('(orientation: landscape)').matches ?? window.innerWidth >= window.innerHeight;
  });
  const [netInfo, setNetInfo] = useState(() => getNetworkSnapshot());

  useEffect(() => {
    setWakeLockActive(platformHal.power.isWakeLockActive());
    setNetInfo(getNetworkSnapshot());
    const u1 = platformHal.subscribe(() => setWakeLockActive(platformHal.power.isWakeLockActive()));
    const u2 = nowPlayingService.subscribe(() => setNowPlaying(nowPlayingService.getSnapshot()));
    return () => {
      u1();
      u2();
    };
  }, [open]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncDisplay = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
      setIsLandscape(
        window.matchMedia?.('(orientation: landscape)').matches ?? window.innerWidth >= window.innerHeight
      );
    };
    window.addEventListener('fullscreenchange', syncDisplay);
    window.addEventListener('orientationchange', syncDisplay);
    window.addEventListener('resize', syncDisplay);
    return () => {
      window.removeEventListener('fullscreenchange', syncDisplay);
      window.removeEventListener('orientationchange', syncDisplay);
      window.removeEventListener('resize', syncDisplay);
    };
  }, []);

  if (!open) return null;

  const lightTheme = isLightTheme(settings.theme);
  const toggleThemeTarget = getThemeToggleTarget(settings.theme);
  const toggleThemeMeta = getThemeMeta(toggleThemeTarget);
  const quickThemes = QUICK_THEME_IDS.map((id) => THEME_REGISTRY.find((t) => t.id === id)).filter(
    (t): t is (typeof THEME_REGISTRY)[number] => Boolean(t)
  );
  const wakeSupported = platformHal.power.isWakeLockSupported();
  const brightness = settings.brightness ?? 100;
  const nightLight = Boolean(settings.nightLight);
  const dnd = Boolean(settings.doNotDisturb);
  const hapticEnabled = settings.mouse?.hapticFeedback !== false;

  const tap = () => {
    if (hapticEnabled) triggerHaptic(10);
  };

  const toggleWakeLock = async () => {
    if (!wakeSupported) {
      onNotify?.('Wake Lock is unavailable in this browser.', 'info');
      return;
    }
    tap();
    const next = await platformHal.power.setWakeLock(!wakeLockActive);
    setWakeLockActive(next);
  };

  const handleBluetoothClick = async () => {
    tap();
    try {
      const device = await requestBluetoothDevice();
      onNotify?.(`Paired Bluetooth device: ${device.name}`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/cancel|aborted/i.test(msg)) return;
      onClose();
      onOpenApp('settings', { tab: 'wireless' });
    }
  };

  const handleFullscreenOrRotate = async () => {
    tap();
    const mobileLike = typeof window !== 'undefined' && window.innerWidth < 768;
    if (mobileLike && typeof screen.orientation !== 'undefined' && typeof (screen.orientation as ScreenOrientation & { lock?: (m: string) => Promise<void> }).lock === 'function') {
      try {
        const orientation = screen.orientation as ScreenOrientation & {
          lock?: (mode: 'landscape' | 'portrait') => Promise<void>;
          unlock?: () => void;
        };
        if (isLandscape) {
          orientation.unlock?.();
          if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
          onNotify?.('Rotation unlocked.', 'info');
        } else {
          if (!document.fullscreenElement) await document.documentElement.requestFullscreen().catch(() => {});
          await orientation.lock?.('landscape');
          setIsLandscape(true);
        }
        return;
      } catch {
        // Fall back to fullscreen toggle
      }
    }
    try {
      const active = await toggleAppFullscreen();
      setIsFullscreen(active);
    } catch {
      onNotify?.('Fullscreen is unavailable in this context.', 'info');
    }
  };

  const tileBase =
    'group flex flex-col items-center justify-center gap-1 rounded-2xl border px-1 py-2 text-center transition-[transform,background-color,border-color,color] duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] active:scale-95';
  const tileIdle = 'border-[var(--nos-border)] bg-white/[0.04] text-[var(--nos-muted)] hover:bg-white/[0.09] hover:text-[var(--nos-text)]';
  const tileActive = 'border-[var(--nos-primary)]/50 bg-[var(--nos-primary)]/20 text-[var(--nos-text)] shadow-[0_0_16px_rgba(var(--nos-glow-rgb),0.18)]';

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      role="dialog"
      aria-label="Quick Settings Control Center"
      className="nos-glass-strong nos-panel-enter fixed inset-x-3 top-[calc(var(--nos-topbar-h)+env(safe-area-inset-top,0px)+8px)] z-[76] mx-auto max-h-[calc(100vh-76px)] w-auto max-w-[372px] overflow-y-auto overscroll-contain rounded-[22px] p-3 text-xs shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-9 sm:mx-0 sm:w-[364px] sm:max-w-[92vw]"
    >
      {/* Slim Header Bar */}
      <div className="mb-2.5 flex items-center justify-between gap-2 px-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-[12px] font-semibold tracking-tight text-[var(--nos-text)]">
            Control Center
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9.5px] font-medium ${
              online ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${online ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            {online ? (netInfo.effectiveType ? netInfo.effectiveType.toUpperCase() : 'Online') : 'Offline'}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {installPrompt && !isStandalone && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onTriggerInstall();
              }}
              className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--nos-primary)]/20 text-[var(--nos-primary)] transition-colors hover:bg-[var(--nos-primary)]/35"
              title="Install nOS App"
              aria-label="Install nOS App"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenClipboard();
            }}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--nos-muted)] transition-colors hover:bg-white/10 hover:text-[var(--nos-text)]"
            title="Clipboard History"
            aria-label="Clipboard History"
          >
            <Clipboard className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenShortcuts();
            }}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--nos-muted)] transition-colors hover:bg-white/10 hover:text-[var(--nos-text)]"
            title="Keyboard Shortcuts"
            aria-label="Keyboard Shortcuts"
          >
            <Keyboard className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenApp('settings');
            }}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--nos-muted)] transition-colors hover:bg-white/10 hover:text-[var(--nos-text)]"
            title="All Settings"
            aria-label="Open Settings"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Cutefish-Inspired Compact 4×2 Quick Toggles Cluster */}
      <div className="grid grid-cols-4 gap-1.5">
        <button
          type="button"
          onClick={() => {
            tap();
            onClose();
            onOpenApp('settings', { tab: 'wireless' });
          }}
          className={`${tileBase} ${online ? tileActive : tileIdle}`}
          title="Wireless & Network Settings"
        >
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-full ${
              online ? 'bg-[var(--nos-primary)] text-[#06101f]' : 'bg-white/10'
            }`}
          >
            {online ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
          </span>
          <span className="text-[10px] font-medium leading-none">{online ? 'Wi-Fi' : 'Offline'}</span>
        </button>

        <button
          type="button"
          onClick={() => void handleBluetoothClick()}
          className={`${tileBase} ${tileIdle}`}
          title="Pair Bluetooth Device"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-[var(--nos-primary)]">
            <Bluetooth className="h-3.5 w-3.5" />
          </span>
          <span className="text-[10px] font-medium leading-none">Bluetooth</span>
        </button>

        <button
          type="button"
          onClick={() => {
            tap();
            void onUpdateSettings({ soundEnabled: !settings.soundEnabled });
          }}
          aria-pressed={settings.soundEnabled}
          className={`${tileBase} ${settings.soundEnabled ? tileActive : tileIdle}`}
          title="Toggle System Sound"
        >
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-full ${
              settings.soundEnabled ? 'bg-[var(--nos-primary)] text-[#06101f]' : 'bg-white/10'
            }`}
          >
            {settings.soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
          </span>
          <span className="text-[10px] font-medium leading-none">{settings.soundEnabled ? 'Sound' : 'Muted'}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            tap();
            void onUpdateSettings({ theme: toggleThemeTarget });
          }}
          aria-pressed={lightTheme}
          className={`${tileBase} ${lightTheme ? tileActive : tileIdle}`}
          title={`Switch to ${toggleThemeMeta.name}`}
        >
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-full ${
              lightTheme ? 'bg-[var(--nos-primary)] text-[var(--nos-primary-fg,#06101f)]' : 'bg-white/10 text-[var(--nos-primary)]'
            }`}
          >
            {lightTheme ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </span>
          <span className="text-[10px] font-medium leading-none">{lightTheme ? 'Light' : 'Dark'}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            tap();
            void onUpdateSettings({ nightLight: !nightLight });
          }}
          aria-pressed={nightLight}
          className={`${tileBase} ${
            nightLight
              ? 'border-amber-400/50 bg-amber-500/20 text-amber-100 shadow-[0_0_16px_rgba(251,191,36,0.18)]'
              : tileIdle
          }`}
          title="Night Light / Eye Care Warm Filter"
        >
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-full ${
              nightLight ? 'bg-amber-400 text-[#1c1303]' : 'bg-white/10'
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
          </span>
          <span className="text-[10px] font-medium leading-none">Night</span>
        </button>

        <button
          type="button"
          onClick={() => void toggleWakeLock()}
          aria-pressed={wakeLockActive}
          className={`${tileBase} ${
            wakeLockActive
              ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-100'
              : tileIdle
          } ${!wakeSupported ? 'opacity-50' : ''}`}
          title={wakeSupported ? 'Keep Screen Awake (Wake Lock)' : 'Wake Lock unavailable'}
        >
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-full ${
              wakeLockActive ? 'bg-emerald-400 text-[#051a12]' : 'bg-white/10'
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
          </span>
          <span className="text-[10px] font-medium leading-none">Awake</span>
        </button>

        <button
          type="button"
          onClick={() => {
            tap();
            void onUpdateSettings({ doNotDisturb: !dnd });
          }}
          aria-pressed={dnd}
          className={`${tileBase} ${
            dnd
              ? 'border-violet-400/50 bg-violet-500/20 text-violet-100'
              : tileIdle
          }`}
          title="Do Not Disturb (Silence Popups & Chimes)"
        >
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-full ${
              dnd ? 'bg-violet-400 text-[#120829]' : 'bg-white/10'
            }`}
          >
            <BellOff className="h-3.5 w-3.5" />
          </span>
          <span className="text-[10px] font-medium leading-none">DND</span>
        </button>

        <button
          type="button"
          onClick={() => void handleFullscreenOrRotate()}
          aria-pressed={isFullscreen}
          className={`${tileBase} ${isFullscreen ? tileActive : tileIdle}`}
          title="Toggle Fullscreen / Landscape"
        >
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-full ${
              isFullscreen ? 'bg-[var(--nos-primary)] text-[#06101f]' : 'bg-white/10'
            }`}
          >
            {typeof window !== 'undefined' && window.innerWidth < 768 ? (
              <RotateCw className="h-3.5 w-3.5" />
            ) : isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </span>
          <span className="text-[10px] font-medium leading-none">
            {typeof window !== 'undefined' && window.innerWidth < 768
              ? isLandscape
                ? 'Unlock'
                : 'Rotate'
              : isFullscreen
              ? 'Exit'
              : 'Full'}
          </span>
        </button>
      </div>

      {/* Merged Sliders Group (Display Brightness + System Volume) */}
      <div className="mt-2 space-y-2 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] px-3 py-2.5">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void onUpdateSettings({ brightness: brightness < 80 ? 100 : 65 })}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/10 text-[var(--nos-primary)] hover:bg-white/15"
            title="Toggle Brightness Preset"
            aria-label="Brightness preset"
          >
            <Sun className="h-3.5 w-3.5" />
          </button>
          <div className="min-w-0 flex-1">
            <OsSlider
              min={40}
              max={100}
              step={2}
              value={brightness}
              onChange={(val) => void onUpdateSettings({ brightness: val })}
              ariaLabel="Display Brightness"
            />
          </div>
          <span className="font-mono-tabular w-8 shrink-0 text-right text-[10px] text-[var(--nos-muted)]">
            {brightness}%
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void onUpdateSettings({ soundEnabled: !settings.soundEnabled })}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/10 text-[var(--nos-primary)] hover:bg-white/15"
            title="Mute / Unmute"
            aria-label="Toggle Mute"
          >
            {settings.soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
          </button>
          <div className="min-w-0 flex-1">
            <OsSlider
              min={0}
              max={1}
              step={0.05}
              value={settings.soundEnabled ? settings.soundVolume : 0}
              onChange={(val) => void onUpdateSettings({ soundVolume: val, soundEnabled: val > 0 })}
              ariaLabel="System Volume"
            />
          </div>
          <span className="font-mono-tabular w-8 shrink-0 text-right text-[10px] text-[var(--nos-muted)]">
            {settings.soundEnabled ? `${Math.round(settings.soundVolume * 100)}%` : 'Off'}
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              const cur =
                settings.glassOpacity ??
                (settings.glassMode === 'solid' ? 95 : settings.glassMode === 'clear' ? 50 : 75);
              const next = cur >= 88 ? 50 : cur <= 60 ? 75 : 95;
              const nextMode: GlassMode = next >= 90 ? 'solid' : next <= 55 ? 'clear' : 'balanced';
              void onUpdateSettings({ glassMode: nextMode, glassOpacity: next });
            }}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/10 text-[var(--nos-primary)] hover:bg-white/15"
            title="Cycle Glass Transparency (Clear 50% / Smooth 75% / Solid 95%)"
            aria-label="Cycle glass transparency"
          >
            <Layers className="h-3.5 w-3.5" />
          </button>
          <div className="min-w-0 flex-1">
            <OsSlider
              min={35}
              max={100}
              step={1}
              value={
                settings.glassOpacity ??
                (settings.glassMode === 'solid' ? 95 : settings.glassMode === 'clear' ? 50 : 75)
              }
              onChange={(val) => {
                const mode: GlassMode = val >= 88 ? 'solid' : val <= 60 ? 'clear' : 'balanced';
                void onUpdateSettings({ glassOpacity: val, glassMode: mode });
              }}
              ariaLabel="Glass Opacity"
            />
          </div>
          <span className="font-mono-tabular w-8 shrink-0 text-right text-[10px] text-[var(--nos-muted)]">
            {settings.glassOpacity ??
              (settings.glassMode === 'solid' ? 95 : settings.glassMode === 'clear' ? 50 : 75)}
            %
          </span>
        </div>
      </div>

      {/* Quick Theme Swatch Strip */}
      <div className="mt-2 flex items-center justify-between gap-2 rounded-2xl border border-[var(--nos-border)] bg-[var(--nos-text)]/[0.03] px-2.5 py-2">
        <span className="shrink-0 text-[10px] font-medium text-[var(--nos-muted)]">Theme</span>
        <div className="flex items-center gap-2" role="group" aria-label="Quick Theme Switcher">
          {quickThemes.map((t) => {
            const active = settings.theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-label={`Switch theme to ${t.name}`}
                aria-pressed={active}
                title={t.name}
                onClick={() => {
                  tap();
                  void onUpdateSettings({ theme: t.id });
                }}
                className={`relative h-5 w-5 rounded-full transition-transform duration-150 hover:scale-110 active:scale-95 ${
                  active
                    ? 'scale-110 ring-2 ring-[var(--nos-primary)] shadow-[0_0_0_3px_rgba(var(--nos-glow-rgb),0.22)]'
                    : 'ring-1 ring-[var(--nos-border-strong)]'
                }`}
                style={{
                  background: `linear-gradient(135deg, ${t.bgHex} 42%, ${t.primaryHex} 100%)`,
                }}
              />
            );
          })}
        </div>
      </div>

      {/* Compact Appearance & FX Strip */}
      <div className="mt-2 flex items-center gap-1.5 rounded-2xl border border-[var(--nos-border)] bg-[var(--nos-text)]/[0.03] p-1.5">
        <div className="grid flex-1 grid-cols-3 gap-0.5 rounded-xl bg-[var(--nos-text)]/[0.07] p-0.5">
          {GLASS_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                tap();
                void onUpdateSettings({ glassMode: m.id, glassOpacity: m.opacity });
              }}
              title={`${m.label} (${m.opacity}% opaque)`}
              className={`rounded-lg py-1 text-[10px] font-medium transition-colors ${
                settings.glassMode === m.id
                  ? 'bg-[var(--nos-primary)] font-semibold text-[var(--nos-primary-fg,#06101f)]'
                  : 'text-[var(--nos-muted)] hover:text-[var(--nos-text)]'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void onUpdateSettings({ fluidLighting: !settings.fluidLighting })}
          aria-pressed={settings.fluidLighting}
          className={`flex h-7 items-center gap-1 rounded-xl border px-2 text-[10px] font-medium transition-colors ${
            settings.fluidLighting
              ? 'border-[var(--nos-primary)]/40 bg-[var(--nos-primary)]/18 text-[var(--nos-text)]'
              : 'border-transparent bg-black/20 text-[var(--nos-muted)] hover:text-[var(--nos-text)]'
          }`}
          title="Fluid Glass Lighting"
        >
          <Sparkles className="h-3 w-3" />
          FX
        </button>
        <button
          type="button"
          onClick={() => void onUpdateSettings({ reducedMotion: !settings.reducedMotion })}
          aria-pressed={settings.reducedMotion}
          className={`flex h-7 items-center rounded-xl border px-2 text-[10px] font-medium transition-colors ${
            settings.reducedMotion
              ? 'border-amber-400/40 bg-amber-500/20 text-amber-200'
              : 'border-transparent bg-black/20 text-[var(--nos-muted)] hover:text-[var(--nos-text)]'
          }`}
          title="Toggle Reduced Motion"
        >
          Calm
        </button>
      </div>

      {/* Live Now Playing Compact Strip (Only when active) */}
      {nowPlaying.active && (
        <div className="mt-2 rounded-2xl border border-[var(--nos-border)] bg-white/[0.04] px-2.5 py-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenApp(nowPlaying.source, nowPlaying.path ? { path: nowPlaying.path } : undefined);
              }}
              className="flex min-w-0 flex-1 items-center gap-2 text-left"
              title="Focus media player"
            >
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                  nowPlaying.source === 'music' ? 'bg-rose-500/20 text-rose-300' : 'bg-violet-500/20 text-violet-300'
                }`}
              >
                {nowPlaying.source === 'music' ? <Music2 className="h-3.5 w-3.5" /> : <Video className="h-3.5 w-3.5" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11px] font-semibold text-[var(--nos-text)]">
                  {nowPlaying.title}
                </span>
                <span className="block truncate text-[9.5px] text-[var(--nos-muted)]">
                  {nowPlaying.playing ? 'Playing' : 'Paused'}
                </span>
              </span>
            </button>
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                onClick={() => nowPlayingService.prev()}
                className="rounded-lg p-1 text-[var(--nos-muted)] hover:bg-white/10 hover:text-[var(--nos-text)]"
                aria-label="Previous track"
              >
                <SkipBack className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => nowPlayingService.togglePlay()}
                className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--nos-primary)] text-[#06101f]"
                aria-label={nowPlaying.playing ? 'Pause' : 'Play'}
              >
                {nowPlaying.playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              </button>
              <button
                type="button"
                onClick={() => nowPlayingService.next()}
                className="rounded-lg p-1 text-[var(--nos-muted)] hover:bg-white/10 hover:text-[var(--nos-text)]"
                aria-label="Next track"
              >
                <SkipForward className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          {nowPlaying.duration > 0 && (
            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/12">
              <div
                className="h-full rounded-full bg-[var(--nos-primary)] transition-[width] duration-150"
                style={{
                  width: `${Math.max(2, Math.min(100, (nowPlaying.currentTime / nowPlaying.duration) * 100))}%`,
                }}
              />
            </div>
          )}
        </div>
      )}

      {/* Compact Utility Footer Row */}
      <div className="mt-2 grid grid-cols-4 gap-1">
        <button
          type="button"
          onClick={() => {
            onClose();
            onTileWindows();
          }}
          className="nos-btn py-1.5 px-1 text-[10px] gap-1"
        >
          <LayoutGrid className="h-3 w-3 text-[var(--nos-primary)]" />
          Tile
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            onResetAllBounds();
          }}
          className="nos-btn py-1.5 px-1 text-[10px] gap-1"
        >
          <RotateCcw className="h-3 w-3 text-[var(--nos-primary)]" />
          Reset
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            window.setTimeout(() => window.print(), 120);
          }}
          className="nos-btn py-1.5 px-1 text-[10px] gap-1"
        >
          <Printer className="h-3 w-3 text-[var(--nos-primary)]" />
          Print
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenApp('settings', { tab: 'printers' });
          }}
          className="nos-btn py-1.5 px-1 text-[10px] gap-1"
        >
          <Settings className="h-3 w-3 text-[var(--nos-primary)]" />
          Devices
        </button>
      </div>
    </div>
  );
};
