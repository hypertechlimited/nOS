import React, { useEffect, useState } from 'react';
import {
  Clipboard,
  Download,
  Keyboard,
  Layers,
  LayoutGrid,
  Moon,
  Music2,
  Pause,
  Play,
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
import { SPRING_PRESETS, type SpringPresetId } from '../../lib/physics';
import { platformHal } from '../../services/hal';
import { nowPlayingService } from '../../services/nowPlayingService';
import type { AppId, GlassMode, UserSettings, WindowLaunchArgs } from '../../types/os';
import { OsSlider, OsSwitch } from '../ui/ExpressiveControls';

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

const GLASS_MODES: GlassMode[] = ['clear', 'balanced', 'solid'];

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
  const [isLandscape, setIsLandscape] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return window.matchMedia?.('(orientation: landscape)').matches ?? window.innerWidth >= window.innerHeight;
  });

  useEffect(() => {
    setWakeLockActive(platformHal.power.isWakeLockActive());
    const u1 = platformHal.subscribe(() => setWakeLockActive(platformHal.power.isWakeLockActive()));
    const u2 = nowPlayingService.subscribe(() => setNowPlaying(nowPlayingService.getSnapshot()));
    return () => {
      u1();
      u2();
    };
  }, [open]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncOrientation = () => {
      const landscape =
        window.matchMedia?.('(orientation: landscape)').matches ?? window.innerWidth >= window.innerHeight;
      setIsLandscape(landscape);
    };
    window.addEventListener('orientationchange', syncOrientation);
    window.addEventListener('resize', syncOrientation);
    return () => {
      window.removeEventListener('orientationchange', syncOrientation);
      window.removeEventListener('resize', syncOrientation);
    };
  }, []);

  if (!open) return null;

  const isLightTheme = settings.theme === 'paper';
  const wakeSupported = platformHal.power.isWakeLockSupported();
  const activePhysics: SpringPresetId = settings.physicsPreset || 'expressive';

  const toggleWakeLock = async () => {
    if (!wakeSupported) return;
    const next = await platformHal.power.setWakeLock(!wakeLockActive);
    setWakeLockActive(next);
  };

  const toggleLandscapeLock = async () => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (mode: 'landscape' | 'portrait' | 'natural' | 'any') => Promise<void>;
      unlock?: () => void;
    };

    try {
      if (isLandscape) {
        if (typeof orientation?.unlock === 'function') {
          orientation.unlock();
        }
        if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
          await document.exitFullscreen().catch(() => {});
        }
        onNotify?.('Screen rotation unlocked.', 'info');
        return;
      }

      if (typeof orientation?.lock !== 'function') {
        onNotify?.('Auto-rotate your device to landscape (rotation lock is unsupported in this browser).', 'info');
        return;
      }

      if (!document.fullscreenElement && typeof document.documentElement.requestFullscreen === 'function') {
        await document.documentElement.requestFullscreen().catch(() => {});
      }
      await orientation.lock('landscape');
      setIsLandscape(true);
      onNotify?.('Rotated to landscape mode.', 'success');
    } catch {
      onNotify?.('Rotate your device physically to enter landscape mode.', 'info');
    }
  };

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      role="dialog"
      aria-label="Quick Settings Control Center"
      className="nos-glass-strong nos-panel-enter fixed inset-x-3 top-[calc(var(--nos-topbar-h)+env(safe-area-inset-top,0px)+8px)] z-[76] mx-auto max-h-[calc(100vh-76px)] w-auto max-w-[336px] overflow-y-auto overscroll-contain rounded-2xl p-3 text-xs shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-9 sm:mx-0 sm:w-[312px] sm:max-w-[92vw]"
    >
      <div className="mb-2.5 flex items-center justify-between px-0.5">
        <span className="text-[11px] font-semibold tracking-tight text-[var(--nos-text)]">
          Quick Settings
        </span>
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenApp('settings');
          }}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-medium text-[var(--nos-muted)] transition-colors hover:bg-white/10 hover:text-[var(--nos-text)]"
        >
          <Settings className="h-3 w-3" />
          All Settings
        </button>
      </div>

      {/* Primary Quick Toggles Grid */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => void onUpdateSettings({ soundEnabled: !settings.soundEnabled })}
          aria-pressed={settings.soundEnabled}
          className={`group flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition-[transform,background-color,border-color] duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] active:scale-95 ${
            settings.soundEnabled
              ? 'border-[var(--nos-primary)]/45 bg-[var(--nos-primary)]/16'
              : 'border-[var(--nos-border)] bg-white/[0.03] hover:bg-white/[0.08]'
          }`}
        >
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-transform duration-150 group-hover:scale-105 ${
              settings.soundEnabled ? 'bg-[var(--nos-primary)] text-[#06101f]' : 'bg-white/10 text-[var(--nos-muted)]'
            }`}
          >
            {settings.soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[11px] font-semibold">Sound</span>
            <span className="block truncate text-[10px] text-[var(--nos-muted)]">
              {settings.soundEnabled ? `${Math.round(settings.soundVolume * 100)}%` : 'Muted'}
            </span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => void onUpdateSettings({ theme: isLightTheme ? 'liquid' : 'paper' })}
          aria-pressed={isLightTheme}
          className={`group flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition-[transform,background-color,border-color] duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] active:scale-95 ${
            isLightTheme
              ? 'border-[var(--nos-primary)]/45 bg-[var(--nos-primary)]/16'
              : 'border-[var(--nos-border)] bg-white/[0.03] hover:bg-white/[0.08]'
          }`}
        >
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-transform duration-150 group-hover:scale-105 ${
              isLightTheme ? 'bg-[var(--nos-primary)] text-[#06101f]' : 'bg-white/10 text-[var(--nos-primary)]'
            }`}
          >
            {isLightTheme ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[11px] font-semibold">Appearance</span>
            <span className="block truncate text-[10px] text-[var(--nos-muted)]">
              {isLightTheme ? 'Paper Light' : 'Liquid Dark'}
            </span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => void toggleWakeLock()}
          disabled={!wakeSupported}
          aria-pressed={wakeLockActive}
          className={`group flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition-[transform,background-color,border-color] duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] active:scale-95 disabled:opacity-50 ${
            wakeLockActive
              ? 'border-emerald-400/45 bg-emerald-500/15'
              : 'border-[var(--nos-border)] bg-white/[0.03] hover:bg-white/[0.08]'
          }`}
        >
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
              wakeLockActive ? 'bg-emerald-400 text-[#051a12]' : 'bg-white/10 text-[var(--nos-muted)]'
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[11px] font-semibold">Wake Lock</span>
            <span className="block truncate text-[10px] text-[var(--nos-muted)]">
              {wakeSupported ? (wakeLockActive ? 'Stay Awake' : 'Auto Sleep') : 'Unavailable'}
            </span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => void toggleLandscapeLock()}
          aria-pressed={isLandscape}
          className={`group flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition-[transform,background-color,border-color] duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] active:scale-95 ${
            isLandscape
              ? 'border-[var(--nos-primary)]/45 bg-[var(--nos-primary)]/16'
              : 'border-[var(--nos-border)] bg-white/[0.03] hover:bg-white/[0.08]'
          }`}
        >
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-transform duration-150 group-hover:scale-105 ${
              isLandscape ? 'bg-[var(--nos-primary)] text-[#06101f]' : 'bg-white/10 text-[var(--nos-muted)]'
            }`}
          >
            <RotateCw className="h-3.5 w-3.5" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[11px] font-semibold">
              {isLandscape ? 'Unlock Rotate' : 'Landscape'}
            </span>
            <span className="block truncate text-[10px] text-[var(--nos-muted)]">
              {isLandscape ? 'Landscape active' : 'One-click rotate'}
            </span>
          </span>
        </button>

        <div className="col-span-2 flex items-center gap-2.5 rounded-xl border border-[var(--nos-border)] bg-white/[0.03] px-2.5 py-2">
          <span
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
              online ? 'bg-emerald-500/20 text-emerald-400' : 'bg-amber-500/20 text-amber-400'
            }`}
          >
            {online ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
          </span>
          <span className="min-w-0 flex-1 flex items-center justify-between gap-2">
            <span className="truncate text-[11px] font-semibold">Network</span>
            <span className="truncate text-[10px] text-[var(--nos-muted)]">
              {online ? 'Connected' : 'Offline Mode'}
            </span>
          </span>
        </div>
      </div>

      {/* Live Now Playing Widget */}
      {nowPlaying.active && (
        <div className="mt-2.5 rounded-xl border border-[var(--nos-border)] bg-white/[0.04] p-2.5">
          <div className="flex items-center gap-2.5">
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
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                  nowPlaying.source === 'music' ? 'bg-rose-500/20 text-rose-300' : 'bg-violet-500/20 text-violet-300'
                }`}
              >
                {nowPlaying.source === 'music' ? <Music2 className="h-4 w-4" /> : <Video className="h-4 w-4" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11px] font-semibold text-[var(--nos-text)]">
                  {nowPlaying.title}
                </span>
                <span className="block truncate text-[10px] text-[var(--nos-muted)]">
                  {nowPlaying.source === 'music' ? 'Music Player' : 'Video Player'} · {nowPlaying.playing ? 'Playing' : 'Paused'}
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
                className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--nos-primary)] text-[#06101f] transition-transform active:scale-95"
                aria-label={nowPlaying.playing ? 'Pause' : 'Play'}
              >
                {nowPlaying.playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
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
            <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/12">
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

      {/* Sound Volume Slider */}
      <div className="mt-2.5 rounded-xl border border-[var(--nos-border)] bg-white/[0.03] p-2.5">
        <div className="mb-1.5 flex items-center justify-between text-[10px]">
          <span className="font-semibold text-[var(--nos-text)]">System Volume</span>
          <span className="font-mono-tabular text-[var(--nos-muted)]">
            {settings.soundEnabled ? `${Math.round(settings.soundVolume * 100)}%` : 'Muted'}
          </span>
        </div>
        <OsSlider
          min={0}
          max={1}
          step={0.05}
          value={settings.soundEnabled ? settings.soundVolume : 0}
          onChange={(val) => void onUpdateSettings({ soundVolume: val, soundEnabled: val > 0 })}
          ariaLabel="System Volume"
        />
      </div>

      {/* Glass Depth Segmented Control */}
      <div className="mt-2.5 rounded-xl border border-[var(--nos-border)] bg-white/[0.03] p-2.5">
        <div className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold text-[var(--nos-text)]">
          <Layers className="h-3 w-3 text-[var(--nos-primary)]" />
          Glass Depth
        </div>
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-black/20 p-0.5">
          {GLASS_MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => void onUpdateSettings({ glassMode: mode })}
              className={`rounded-md py-1 text-[10px] font-medium capitalize transition-[transform,background-color,color] duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] active:scale-95 ${
                settings.glassMode === mode
                  ? 'bg-[var(--nos-primary)] text-[#06101f] font-semibold shadow-sm'
                  : 'text-[var(--nos-muted)] hover:text-[var(--nos-text)]'
              }`}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>

      {/* Motion Expression Preset */}
      <div className="mt-2.5 rounded-xl border border-[var(--nos-border)] bg-white/[0.03] p-2.5 space-y-2">
        <div className="flex items-center justify-between text-[10px]">
          <span className="flex items-center gap-1.5 font-semibold text-[var(--nos-text)]">
            <Sparkles className="h-3 w-3 text-[var(--nos-primary)]" />
            Motion Feel
          </span>
          <span className="text-[var(--nos-muted)]">{SPRING_PRESETS[activePhysics].label}</span>
        </div>
        <div className="grid grid-cols-4 gap-1 rounded-lg bg-black/20 p-0.5">
          {(Object.keys(SPRING_PRESETS) as SpringPresetId[]).map((pid) => (
            <button
              key={pid}
              type="button"
              onClick={() => void onUpdateSettings({ physicsPreset: pid })}
              className={`rounded-md py-1 text-[10px] font-medium transition-[transform,background-color,color] duration-150 active:scale-95 ${
                activePhysics === pid
                  ? 'bg-[var(--nos-primary)] text-[#06101f] font-semibold'
                  : 'text-[var(--nos-muted)] hover:text-[var(--nos-text)]'
              }`}
            >
              {SPRING_PRESETS[pid].label}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <span className="text-[10px] text-[var(--nos-muted)]">Fluid Lighting</span>
          <OsSwitch
            size="sm"
            checked={settings.fluidLighting}
            reducedMotion={settings.reducedMotion}
            ariaLabel="Toggle fluid lighting"
            onChange={(next) => void onUpdateSettings({ fluidLighting: next })}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] text-[var(--nos-muted)]">Reduced Motion</span>
          <OsSwitch
            size="sm"
            checked={settings.reducedMotion}
            reducedMotion={settings.reducedMotion}
            ariaLabel="Toggle reduced motion"
            onChange={(next) => void onUpdateSettings({ reducedMotion: next })}
          />
        </div>
      </div>

      {/* Grouped Utility Actions */}
      <div className="mt-2.5 grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenClipboard();
          }}
          className="nos-btn justify-start py-1.5 px-2.5 text-[10px]"
        >
          <Clipboard className="h-3 w-3 text-[var(--nos-primary)]" />
          Clipboard
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenShortcuts();
          }}
          className="nos-btn justify-start py-1.5 px-2.5 text-[10px]"
        >
          <Keyboard className="h-3 w-3 text-[var(--nos-primary)]" />
          Shortcuts
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            onTileWindows();
          }}
          className="nos-btn justify-start py-1.5 px-2.5 text-[10px]"
        >
          <LayoutGrid className="h-3 w-3 text-[var(--nos-primary)]" />
          Tile Windows
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            onResetAllBounds();
          }}
          className="nos-btn justify-start py-1.5 px-2.5 text-[10px]"
        >
          <RotateCcw className="h-3 w-3 text-[var(--nos-primary)]" />
          Reset Layout
        </button>
      </div>

      {installPrompt && !isStandalone && (
        <button
          type="button"
          onClick={() => {
            onClose();
            onTriggerInstall();
          }}
          className="nos-btn nos-btn-primary mt-2 w-full py-1.5 text-[11px]"
        >
          <Download className="h-3.5 w-3.5" />
          Install nOS Desktop App
        </button>
      )}
    </div>
  );
};
