import React, { useEffect, useState } from 'react';
import {
  FilePlus2,
  Keyboard,
  Layers,
  LayoutGrid,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Sun,
  Moon,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { APP_REGISTRY, type AppDefinition } from '../../lib/apps';
import { getThemeMeta, getThemeToggleTarget, isLightTheme } from '../../lib/themes';
import { platformHal } from '../../services/hal';
import type {
  AppId,
  GlassMode,
  RecentFileEntry,
  UserSettings,
  WindowLaunchArgs,
} from '../../types/os';
import { AppIconBadge } from '../AppIconBadge';

interface AppLauncherProps {
  open: boolean;
  settings: UserSettings;
  recentFiles: RecentFileEntry[];
  onOpenApp: (appId: AppId, args?: WindowLaunchArgs, opts?: { forceNewWindow?: boolean }) => void;
  onAppContextMenu: (appId: AppId, x: number, y: number) => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => Promise<void>;
  onOpenPalette: () => void;
  onTileWindows: () => void;
  onCascadeWindows: () => void;
  onOpenShortcuts: () => void;
  onClose: () => void;
}

type CategoryFilter = 'All' | AppDefinition['category'];
const CATEGORIES: CategoryFilter[] = ['All', 'Core', 'Productivity', 'Web Apps', 'Creative', 'System', 'Utilities'];
const GLASS_ORDER: GlassMode[] = ['clear', 'balanced', 'solid'];

export const AppLauncher: React.FC<AppLauncherProps> = ({
  open,
  settings,
  recentFiles,
  onOpenApp,
  onAppContextMenu,
  onUpdateSettings,
  onOpenPalette,
  onTileWindows,
  onCascadeWindows,
  onOpenShortcuts,
  onClose,
}) => {
  const [category, setCategory] = useState<CategoryFilter>('All');
  const [mobileTab, setMobileTab] = useState<'apps' | 'control'>('apps');
  const [wakeLockActive, setWakeLockActive] = useState(() => platformHal.power.isWakeLockActive());

  useEffect(() => {
    setWakeLockActive(platformHal.power.isWakeLockActive());
    if (open) setMobileTab('apps');
    return platformHal.subscribe(() => setWakeLockActive(platformHal.power.isWakeLockActive()));
  }, [open]);

  if (!open) return null;

  const filteredApps =
    category === 'All' ? APP_REGISTRY : APP_REGISTRY.filter((app) => app.category === category);

  const cycleGlass = () => {
    const idx = GLASS_ORDER.indexOf(settings.glassMode);
    const next = GLASS_ORDER[(idx + 1) % GLASS_ORDER.length];
    void onUpdateSettings({ glassMode: next });
  };

  const toggleWakeLock = async () => {
    if (!platformHal.power.isWakeLockSupported()) return;
    try {
      const next = await platformHal.power.setWakeLock(!wakeLockActive);
      setWakeLockActive(next);
    } catch {
      // Blocked by Security settings or unsupported host
    }
  };

  const lightTheme = isLightTheme(settings.theme);
  const currentThemeMeta = getThemeMeta(settings.theme);
  const toggleThemeTarget = getThemeToggleTarget(settings.theme);

  return (
    <div className="nos-no-print pointer-events-none fixed inset-x-0 bottom-20 z-[65] flex justify-center px-3">
      <div
        onClick={(e) => e.stopPropagation()}
        className="nos-glass-strong nos-popover-enter pointer-events-auto flex max-h-[calc(100dvh-var(--nos-topbar-h)-98px)] h-[min(calc(100dvh-var(--nos-topbar-h)-98px),510px)] w-[min(95vw,760px)] flex-col overflow-hidden rounded-3xl p-4 sm:p-5 shadow-2xl md:grid md:grid-cols-[1fr_258px] md:gap-5"
      >
      {/* Mobile-only pane switcher so Applications grid and Quick Control never squash each other */}
      <div className="mb-3 flex shrink-0 items-center justify-between gap-2 md:hidden">
        <div className="grid flex-1 grid-cols-2 gap-1 rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] p-1">
          <button
            type="button"
            onClick={() => setMobileTab('apps')}
            className={`rounded-lg py-1.5 text-[11px] font-medium transition-colors ${
              mobileTab === 'apps'
                ? 'bg-[var(--nos-primary)] text-[var(--nos-primary-fg)] font-semibold'
                : 'text-[var(--nos-muted)]'
            }`}
          >
            Applications
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('control')}
            className={`rounded-lg py-1.5 text-[11px] font-medium transition-colors ${
              mobileTab === 'control'
                ? 'bg-[var(--nos-primary)] text-[var(--nos-primary-fg)] font-semibold'
                : 'text-[var(--nos-muted)]'
            }`}
          >
            Quick Control
          </button>
        </div>
        <button
          type="button"
          onClick={onOpenPalette}
          className="nos-btn shrink-0 px-2.5 py-1.5 text-[11px]"
        >
          <Search className="h-3 w-3" /> Spotlight
        </button>
      </div>

      {/* Left Column: Pinned Header + Scrollable Application Grid ONLY */}
      <div className={`${mobileTab === 'apps' ? 'flex' : 'hidden'} md:flex min-h-0 flex-1 flex-col overflow-hidden`}>
        <div className="shrink-0 space-y-2.5 pb-3">
          <div className="hidden md:flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold tracking-tight">Applications</h2>
              <p className="text-[10px] text-[var(--nos-muted)]">
                Right-click any app for window, dock &amp; process options
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenPalette}
              className="nos-btn shrink-0 px-2.5 py-1 text-[11px]"
            >
              <Search className="h-3 w-3" /> Spotlight
            </button>
          </div>

          <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--nos-border)] pb-1.5">
            {CATEGORIES.map((cat) => {
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`shrink-0 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-[var(--nos-primary)]/18 text-[var(--nos-primary)] font-semibold'
                      : 'text-[var(--nos-muted)] hover:bg-white/8 hover:text-[var(--nos-text)]'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        {/* Strictly ONLY the Application Grid scrolls */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {filteredApps.map((app) => (
              <div
                key={app.id}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onAppContextMenu(app.id, e.clientX, e.clientY);
                }}
                className="group relative flex flex-col items-center gap-1.5 rounded-2xl p-2.5 text-center transition-[transform,background-color] duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] hover:bg-white/10 active:scale-95"
              >
                <button
                  type="button"
                  onClick={() => onOpenApp(app.id)}
                  className="flex flex-col items-center gap-1.5 focus:outline-none"
                >
                  <AppIconBadge
                    appId={app.id}
                    size="lg"
                    className="transition-transform duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] group-hover:-translate-y-0.5 group-hover:scale-108"
                  />
                  <span className="max-w-full truncate text-[11px] font-medium">{app.name}</span>
                  {app.tier !== 'core' && (
                    <span className="text-[9.5px] font-medium tracking-wide text-[var(--nos-muted)]">
                      {app.tier === 'beta' ? 'Beta' : 'Lab'}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenApp(app.id, undefined, { forceNewWindow: true });
                  }}
                  className="absolute right-1.5 top-1.5 hidden h-5 w-5 items-center justify-center rounded-md bg-black/60 text-white/90 hover:bg-[var(--nos-primary)] hover:text-[var(--nos-primary-fg)] group-hover:flex"
                  title={`Open new ${app.name} window`}
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right Column: Static Fixed Quick Actions + Recent Files */}
      <div
        className={`${
          mobileTab === 'control' ? 'flex min-h-0 flex-1 overflow-y-auto overscroll-contain' : 'hidden'
        } md:flex md:min-h-0 md:shrink-0 md:overflow-y-auto md:overscroll-contain flex-col justify-between gap-3 pr-0.5 text-xs md:border-l md:border-[var(--nos-border)] md:pl-5`}
      >
        <div>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--nos-muted)]">
              Quick Control
            </h3>
          </div>

          {/* Fluid & Futuristic Interactive Toggle Tiles */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => void onUpdateSettings({ soundEnabled: !settings.soundEnabled })}
              aria-pressed={settings.soundEnabled}
              className={`group relative overflow-hidden rounded-xl border p-2.5 text-left transition-all duration-200 ${
                settings.soundEnabled
                  ? 'border-[var(--nos-primary)]/45 bg-[var(--nos-primary)]/14 shadow-[0_0_20px_rgba(var(--nos-glow-rgb),0.18)]'
                  : 'border-[var(--nos-border)] bg-[var(--nos-card-bg)] hover:border-[var(--nos-border-strong)] hover:bg-[var(--nos-card-hover-bg)]'
              }`}
            >
              <div className="flex items-center justify-between">
                {settings.soundEnabled ? (
                  <Volume2 className="h-4 w-4 text-[var(--nos-primary)] transition-transform duration-200 group-hover:scale-110" />
                ) : (
                  <VolumeX className="h-4 w-4 text-[var(--nos-muted)]" />
                )}
                <span
                  className={`inline-flex h-3.5 w-6 items-center rounded-md p-0.5 transition-colors duration-200 ${
                    settings.soundEnabled ? 'bg-[var(--nos-primary)] justify-end' : 'bg-white/15 justify-start'
                  }`}
                >
                  <span className="h-2.5 w-2.5 rounded-sm bg-white shadow" />
                </span>
              </div>
              <div className="mt-2 text-[11px] font-semibold">Audio</div>
              <div className="text-[10px] text-[var(--nos-muted)]">
                {settings.soundEnabled ? `${Math.round(settings.soundVolume * 100)}% Active` : 'Muted'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => void onUpdateSettings({ theme: toggleThemeTarget })}
              aria-pressed={lightTheme}
              className={`group relative overflow-hidden rounded-xl border p-2.5 text-left transition-all duration-200 ${
                lightTheme
                  ? 'border-[var(--nos-primary)]/45 bg-[var(--nos-primary)]/14 shadow-[0_0_20px_rgba(var(--nos-glow-rgb),0.18)]'
                  : 'border-[var(--nos-border)] bg-[var(--nos-card-bg)] hover:border-[var(--nos-border-strong)] hover:bg-[var(--nos-card-hover-bg)]'
              }`}
            >
              <div className="flex items-center justify-between">
                {lightTheme ? (
                  <Sun className="h-4 w-4 text-[var(--nos-primary)] transition-transform duration-200 group-hover:rotate-45" />
                ) : (
                  <Moon className="h-4 w-4 text-[var(--nos-primary)] transition-transform duration-200 group-hover:-rotate-12" />
                )}
                <span
                  className={`inline-flex h-3.5 w-6 items-center rounded-md p-0.5 transition-colors duration-200 ${
                    lightTheme ? 'bg-[var(--nos-primary)] justify-end' : 'bg-white/15 justify-start'
                  }`}
                >
                  <span className="h-2.5 w-2.5 rounded-sm bg-white shadow" />
                </span>
              </div>
              <div className="mt-2 text-[11px] font-semibold">{currentThemeMeta.shortName}</div>
              <div className="text-[10px] text-[var(--nos-muted)]">
                {lightTheme ? 'Light Canvas' : 'Dark Canvas'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => void toggleWakeLock()}
              disabled={!platformHal.power.isWakeLockSupported()}
              aria-pressed={wakeLockActive}
              className={`group relative overflow-hidden rounded-xl border p-2.5 text-left transition-all duration-200 ${
                wakeLockActive
                  ? 'border-emerald-400/50 bg-emerald-500/14 shadow-[0_0_18px_rgba(16,185,129,0.2)]'
                  : 'border-[var(--nos-border)] bg-[var(--nos-card-bg)] hover:border-[var(--nos-border-strong)] hover:bg-[var(--nos-card-hover-bg)]'
              }`}
            >
              <div className="flex items-center justify-between">
                <Zap
                  className={`h-4 w-4 transition-transform duration-200 group-hover:scale-110 ${
                    wakeLockActive ? 'text-emerald-400' : 'text-[var(--nos-muted)]'
                  }`}
                />
                <span
                  className={`font-mono-tabular text-[9px] font-semibold uppercase tracking-wider ${
                    wakeLockActive ? 'text-emerald-400' : 'text-[var(--nos-muted)]'
                  }`}
                >
                  {wakeLockActive ? 'Awake' : 'Auto'}
                </span>
              </div>
              <div className="mt-2 text-[11px] font-semibold">Wake Lock</div>
              <div className="text-[10px] text-[var(--nos-muted)]">
                {platformHal.power.isWakeLockSupported() ? (wakeLockActive ? 'Display Awake' : 'Auto Sleep') : 'Unsupported'}
              </div>
            </button>

            <button
              type="button"
              onClick={cycleGlass}
              className="group relative overflow-hidden rounded-xl border border-[var(--nos-border)] bg-[var(--nos-card-bg)] p-2.5 text-left shadow-[inset_0_1px_0_var(--nos-rim-highlight)] transition-all duration-200 hover:border-[var(--nos-primary)]/40 hover:bg-[var(--nos-card-hover-bg)]"
            >
              <div className="flex items-center justify-between">
                <Layers className="h-4 w-4 text-[var(--nos-primary)] transition-transform duration-200 group-hover:scale-110" />
                <span className="font-mono-tabular text-[9px] uppercase text-[var(--nos-primary)]">
                  {settings.glassMode}
                </span>
              </div>
              <div className="mt-2 text-[11px] font-semibold">Glass Depth</div>
              <div className="text-[10px] text-[var(--nos-muted)]">Tap to cycle</div>
            </button>

            <button
              type="button"
              onClick={onTileWindows}
              className="group rounded-xl border border-[var(--nos-border)] bg-[var(--nos-card-bg)] p-2.5 text-left shadow-[inset_0_1px_0_var(--nos-rim-highlight)] transition-all duration-200 hover:border-[var(--nos-primary)]/40 hover:bg-[var(--nos-card-hover-bg)]"
            >
              <div className="flex items-center justify-between">
                <LayoutGrid className="h-4 w-4 text-[var(--nos-primary)] transition-transform duration-200 group-hover:scale-110" />
                <span className="font-mono-tabular text-[9px] text-[var(--nos-muted)]">⌥⇧T</span>
              </div>
              <div className="mt-2 text-[11px] font-semibold">Tile Grid</div>
              <div className="text-[10px] text-[var(--nos-muted)]">Arrange open</div>
            </button>

            <button
              type="button"
              onClick={() => void onUpdateSettings({ reducedMotion: !settings.reducedMotion })}
              aria-pressed={!settings.reducedMotion}
              className={`group rounded-xl border p-2.5 text-left transition-all duration-200 ${
                !settings.reducedMotion
                  ? 'border-[var(--nos-primary)]/45 bg-[var(--nos-primary)]/12'
                  : 'border-[var(--nos-border)] bg-[var(--nos-card-bg)] hover:border-[var(--nos-border-strong)] hover:bg-[var(--nos-card-hover-bg)]'
              }`}
            >
              <div className="flex items-center justify-between">
                <Sparkles className="h-4 w-4 text-[var(--nos-primary)] transition-transform duration-200 group-hover:scale-110" />
                <span className="font-mono-tabular text-[9px] text-[var(--nos-muted)]">
                  {settings.reducedMotion ? 'LOW' : 'FX'}
                </span>
              </div>
              <div className="mt-2 text-[11px] font-semibold">Motion FX</div>
              <div className="text-[10px] text-[var(--nos-muted)]">
                {settings.reducedMotion ? 'Reduced' : 'Fluid'}
              </div>
            </button>
          </div>

          <div className="mt-2 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onOpenApp('textpad', undefined, { forceNewWindow: true })}
              className="nos-btn flex-1 py-1.5 text-[11px]"
            >
              <FilePlus2 className="h-3.5 w-3.5 text-[var(--nos-primary)]" /> Note
            </button>
            <button
              type="button"
              onClick={onCascadeWindows}
              className="nos-btn py-1.5 px-2.5 text-[11px]"
              title="Reset Window Bounds"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenShortcuts();
              }}
              className="nos-btn py-1.5 px-2.5 text-[11px]"
              title="Keyboard Shortcuts"
            >
              <Keyboard className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Fixed Recent Files Card */}
        <div className="border-t border-[var(--nos-border)] pt-2.5">
          <h3 className="mb-1.5 text-[11px] font-semibold text-[var(--nos-muted)]">Recent Files</h3>
          {recentFiles.length === 0 ? (
            <p className="text-[11px] text-[var(--nos-muted)]">Files you open appear here.</p>
          ) : (
            <div className="space-y-1">
              {recentFiles.slice(0, 3).map((r) => (
                <button
                  key={r.path}
                  type="button"
                  onClick={() => onOpenApp(r.appId, { path: r.path })}
                  className="flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-white/10"
                >
                  <AppIconBadge appId={r.appId} size="xs" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[11px] font-medium">{r.name}</div>
                    <div className="font-mono-tabular truncate text-[10px] text-[var(--nos-muted)]">{r.path}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      </div>
    </div>
  );
};
