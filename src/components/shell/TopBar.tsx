import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  ChevronLeft,
  Clipboard,
  Download,
  Keyboard,
  Lock,
  LogOut,
  MoreHorizontal,
  Music2,
  Pause,
  Play,
  Search,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Timer,
  Video,
  X,
} from 'lucide-react';
import { adToBs, formatBsDate } from '../../lib/bsDate';
import { formatBadgeCount, markAllNotificationsRead, markAppNotificationsRead } from '../../lib/notifications';
import { agentBroker } from '../../services/agentBroker';
import { antivirusService } from '../../services/antivirusService';
import { CONTINUITY_TARGET_LABELS, continuityService } from '../../services/continuityService';
import { nowPlayingService } from '../../services/nowPlayingService';
import { formatDurationClock, timerService } from '../../services/timerService';
import {
  DEFAULT_LOCALE,
  type AppId,
  type OsNotificationItem,
  type PublicUser,
  type SnapPreviewZone,
  type SnapZone,
  type SystemInfo,
  type UserSettings,
  type WindowLaunchArgs,
  type WindowState,
} from '../../types/os';
import { AppIconBadge } from '../AppIconBadge';
import { AvatarBadge } from '../AvatarBadge';
import { BatteryWidget } from '../BatteryWidget';
import { ClockPanel } from './ClockPanel';
import { ControlCenter } from './ControlCenter';
import { MacMenuBar, type MacMenuId } from './MacMenuBar';
import { MobileOverflowSheet } from './MobileOverflowSheet';
import { PWAInstallButton } from './PWAInstallButton';
import { PrivacyIndicators } from './PrivacyIndicators';
import { WeatherWidget } from './WeatherWidget';
import { OsIcon } from '../ui/OsIcon';

interface TopBarProps {
  user: PublicUser;
  settings: UserSettings;
  systemInfo: SystemInfo | null;
  online: boolean;
  isMobile: boolean;
  focusedWindow: WindowState | null;
  clock: Date;
  notifications: OsNotificationItem[];
  totalUnread: number;
  installPrompt: any;
  isStandalone?: boolean;
  notifOpen: boolean;
  userMenuOpen: boolean;
  clockOpen: boolean;
  controlOpen: boolean;
  weatherOpen: boolean;
  activeMenu: MacMenuId;
  onSelectMenu: (menu: MacMenuId) => void;
  onToggleControl: () => void;
  onToggleNotif: () => void;
  onToggleUserMenu: () => void;
  onToggleClock: () => void;
  onToggleWeather: () => void;
  onOpenPalette: () => void;
  onOpenClipboard: () => void;
  onOpenShortcuts: () => void;
  onTriggerInstall: () => void;
  onNewDesktopFile: () => void;
  onNewDesktopFolder: () => void;
  onTileWindows: () => void;
  onResetAllBounds: () => void;
  onSnapWindow: (id: string, side: SnapZone) => void;
  onPreviewSnapZone?: (zone: SnapPreviewZone) => void;
  onMinimizeWindow: (id: string) => void;
  onToggleMaximize: (id: string) => void;
  onCloseWindow: (id: string) => void;
  onOpenApp: (appId: AppId, args?: WindowLaunchArgs, opts?: { forceNewWindow?: boolean }) => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => Promise<void>;
  onSetNotifications: React.Dispatch<React.SetStateAction<OsNotificationItem[]>>;
  onOpenAbout: () => void;
  onNotify: (message: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
  onSignOut: () => Promise<void>;
}

export const TopBar: React.FC<TopBarProps> = ({
  user,
  settings,
  systemInfo,
  online,
  isMobile,
  focusedWindow,
  clock,
  notifications,
  totalUnread,
  installPrompt,
  isStandalone = false,
  notifOpen,
  userMenuOpen,
  clockOpen,
  controlOpen,
  weatherOpen,
  activeMenu,
  onSelectMenu,
  onToggleControl,
  onToggleNotif,
  onToggleUserMenu,
  onToggleClock,
  onToggleWeather,
  onOpenPalette,
  onOpenClipboard,
  onOpenShortcuts,
  onTriggerInstall,
  onNewDesktopFile,
  onNewDesktopFolder,
  onTileWindows,
  onResetAllBounds,
  onSnapWindow,
  onPreviewSnapZone,
  onMinimizeWindow,
  onToggleMaximize,
  onCloseWindow,
  onOpenApp,
  onUpdateSettings,
  onSetNotifications,
  onOpenAbout,
  onNotify,
  onSignOut,
}) => {
  const [timerState, setTimerState] = useState(() => timerService.getState());
  const [nowPlaying, setNowPlaying] = useState(() => nowPlayingService.getSnapshot());
  const [agentState, setAgentState] = useState(() => agentBroker.getState());
  const [avConfig, setAvConfig] = useState(() => antivirusService.getConfig());
  const [lastThreats, setLastThreats] = useState(() => antivirusService.getScanHistory()[0]?.threatsFound ?? 0);
  const [incomingHandoff, setIncomingHandoff] = useState(() => continuityService.getIncomingHandoff());
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  useEffect(() => {
    if (!isMobile && mobileDrawerOpen) setMobileDrawerOpen(false);
  }, [isMobile, mobileDrawerOpen]);

  useEffect(() => {
    const u1 = timerService.subscribe(() => setTimerState(timerService.getState()));
    const u2 = nowPlayingService.subscribe(() => setNowPlaying(nowPlayingService.getSnapshot()));
    const u3 = agentBroker.subscribe(() => setAgentState(agentBroker.getState()));
    const u4 = antivirusService.subscribe(() => {
      setAvConfig(antivirusService.getConfig());
      setLastThreats(antivirusService.getScanHistory()[0]?.threatsFound ?? 0);
    });
    const u5 = continuityService.subscribe(() => setIncomingHandoff(continuityService.getIncomingHandoff()));
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
    };
  }, []);

  const locale = settings.locale || DEFAULT_LOCALE;
  const tzOpt = locale.region === 'local' ? undefined : locale.region;
  const bsToday = locale.showBsDate ? adToBs(clock, tzOpt) : null;
  let clockStr: string;
  try {
    clockStr = clock.toLocaleTimeString([], {
      timeZone: tzOpt,
      hour: '2-digit',
      minute: '2-digit',
      second: locale.showSeconds ? '2-digit' : undefined,
      hour12: locale.hour12,
    });
  } catch {
    clockStr = clock.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  return (
    <>
    <header className="nos-topbar nos-glass-strong fixed inset-x-0 top-0 z-50 flex items-center justify-between gap-2 border-x-0 border-t-0 px-2 sm:px-3">
      {/* Left Zone: Brand + Active App + macOS Style Menus */}
      <div className="flex min-w-0 items-center gap-1.5">
        {isMobile && focusedWindow && !focusedWindow.minimized ? (
          <button
            type="button"
            onClick={() => onMinimizeWindow(focusedWindow.id)}
            className="flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2.5 text-xs font-medium text-[var(--nos-text)] transition-colors hover:bg-[var(--nos-fill-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nos-focus-ring)] md:h-7 md:min-h-0 md:rounded-lg md:px-2"
          >
            <OsIcon icon={ChevronLeft} size="md" />
            <span>Home</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenAbout();
            }}
            className="flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-2 text-xs font-semibold tracking-tight transition-colors hover:bg-[var(--nos-fill-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nos-focus-ring)] select-none md:h-7 md:min-h-0 md:rounded-lg md:px-1.5"
            title="About nOS"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
              <rect width="24" height="24" rx="7" fill="var(--nos-primary)" />
              <path
                d="M7.5 16.5v-9l9 9v-9"
                fill="none"
                stroke="#06101f"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>nOS</span>
          </button>
        )}

        <MacMenuBar
          activeMenu={activeMenu}
          focusedWindow={focusedWindow}
          settings={settings}
          onSelectMenu={onSelectMenu}
          onOpenApp={onOpenApp}
          onOpenPalette={onOpenPalette}
          onOpenClipboard={onOpenClipboard}
          onOpenShortcuts={onOpenShortcuts}
          onNewDesktopFile={onNewDesktopFile}
          onNewDesktopFolder={onNewDesktopFolder}
          onTileWindows={onTileWindows}
          onResetAllBounds={onResetAllBounds}
          onSnapWindow={onSnapWindow}
          onPreviewSnapZone={onPreviewSnapZone}
          onMinimizeWindow={onMinimizeWindow}
          onToggleMaximize={onToggleMaximize}
          onCloseWindow={onCloseWindow}
          onUpdateSettings={onUpdateSettings}
          onOpenAbout={onOpenAbout}
          onNotify={onNotify}
        />

        {focusedWindow && !focusedWindow.minimized && (
          <span className="hidden lg:inline-block ml-1 max-w-[180px] truncate border-l border-[var(--nos-border)] pl-2.5 text-[11px] font-medium text-[var(--nos-muted)]">
            {focusedWindow.title}
          </span>
        )}
      </div>

      {/* Right Zone: Agent Stop + Continuity Pull + Now Playing + Security + Spotlight + Quick Settings */}
      <div className="flex shrink-0 items-center gap-1">
        {incomingHandoff && (
          <div className="hidden lg:flex h-7 items-center gap-1 rounded-lg border border-emerald-400/45 bg-emerald-500/15 pl-2 pr-1 text-[10.5px] font-medium text-[var(--nos-text-success)]">
            <button
              type="button"
              onClick={() => {
                onOpenApp(incomingHandoff.appId, incomingHandoff.args, { forceNewWindow: true });
                continuityService.dismissIncoming();
                onNotify(`Resumed "${incomingHandoff.title}" from Super Device.`, 'success');
              }}
              className="flex items-center gap-1 hover:underline"
              title={`Resume ${incomingHandoff.title} handed off for ${CONTINUITY_TARGET_LABELS[incomingHandoff.target]}`}
            >
              <Share2 className="h-3 w-3 shrink-0" />
              <span className="max-w-[115px] truncate">Pull: {incomingHandoff.title}</span>
            </button>
            <button
              type="button"
              onClick={() => continuityService.dismissIncoming()}
              className="rounded p-0.5 text-[var(--nos-muted)] hover:text-[var(--nos-text)]"
              aria-label="Dismiss Continuity Handoff"
              title="Dismiss handoff"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}
        {(agentState.status === 'active' || agentState.status === 'paused') && agentState.activeSession && (
          <div
            className={`flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium ${
              agentState.status === 'paused'
                ? 'border-amber-500/40 bg-amber-500/18 text-[var(--nos-text-warning)]'
                : 'border-rose-500/40 bg-rose-500/18 text-[var(--nos-text-danger)]'
            }`}
            role="status"
            aria-live="polite"
          >
            <span className="max-w-[120px] truncate">
              {agentState.status === 'paused' ? 'Paused' : agentState.activeSession.actor}
            </span>
            {agentState.status === 'paused' && (
              <button
                type="button"
                onClick={() => agentBroker.resumeSession()}
                className="rounded-md bg-[var(--nos-fill)] px-1.5 py-0.5 text-[10px] hover:bg-[var(--nos-fill-active)]"
                title="Resume agent session"
              >
                Resume
              </button>
            )}
            <button
              type="button"
              onClick={() => agentBroker.stopSession('Stopped via TopBar kill-switch')}
              className="flex items-center gap-0.5 rounded-md bg-rose-500/35 px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-rose-500/55"
              title="Stop active agent or remote control session"
              aria-label="Stop active agent session"
            >
              <Square className="h-2.5 w-2.5 fill-current" />
              Stop
            </button>
          </div>
        )}
        <div className="hidden md:flex items-center">
          <PrivacyIndicators onOpenApp={onOpenApp} />
        </div>
        {nowPlaying.active && (
          <div className="hidden md:flex h-7 items-center gap-1 rounded-lg border border-[var(--nos-border)] bg-[var(--nos-fill)] pl-1.5 pr-1 text-[11px] transition-colors hover:bg-[var(--nos-fill-hover)]">
            <button
              type="button"
              onClick={() => onOpenApp(nowPlaying.source, nowPlaying.path ? { path: nowPlaying.path } : undefined)}
              className="flex max-w-[120px] items-center gap-1.5 truncate text-left text-[var(--nos-text)]"
              title={`Open ${nowPlaying.source === 'music' ? 'Music Player' : 'Video Player'} — ${nowPlaying.title}`}
            >
              {nowPlaying.source === 'music' ? (
                <Music2 className="h-3 w-3 shrink-0 text-rose-500 dark:text-rose-300" />
              ) : (
                <Video className="h-3 w-3 shrink-0 text-violet-500 dark:text-violet-300" />
              )}
              <span className="truncate font-medium">{nowPlaying.title}</span>
            </button>
            <button
              type="button"
              onClick={() => nowPlayingService.togglePlay()}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[var(--nos-primary)]/20 text-[var(--nos-primary)] hover:bg-[var(--nos-primary)]/35"
              title={nowPlaying.playing ? 'Pause' : 'Play'}
              aria-label={nowPlaying.playing ? 'Pause active media' : 'Play active media'}
            >
              {nowPlaying.playing ? <Pause className="h-2.5 w-2.5" /> : <Play className="h-2.5 w-2.5" />}
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => onOpenApp('security', { tab: lastThreats > 0 ? 'antivirus' : 'overview' })}
          className="relative hidden md:flex h-7 w-7 items-center justify-center rounded-lg text-[var(--nos-muted)] transition-colors hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]"
          title={
            lastThreats > 0
              ? `Security Guard (${lastThreats} alert(s) found)`
              : avConfig.webShieldEnabled
                ? 'Security Guard · Web Shield Active'
                : 'Security Guard · Web Shield Paused'
          }
          aria-label="Open Hybrid Security Guard"
        >
          <OsIcon
            icon={ShieldCheck}
            size="sm"
            className={
              lastThreats > 0
                ? 'text-[var(--nos-text-danger)]'
                : avConfig.webShieldEnabled
                  ? 'text-[var(--nos-text-success)]'
                  : 'text-[var(--nos-text-warning)]'
            }
          />
        </button>

        {!isStandalone && (
          <PWAInstallButton compact className="hidden lg:inline-flex h-7 rounded-lg" />
        )}

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenPalette();
          }}
          className="flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-transparent text-[11px] text-[var(--nos-muted)] transition-[transform,background-color,color] duration-150 hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nos-focus-ring)] active:scale-95 md:h-7 md:min-h-0 md:min-w-0 md:rounded-lg md:border-[var(--nos-border)] md:bg-[var(--nos-fill)] md:px-2.5"
          title="Spotlight Search (Ctrl/Cmd + K)"
          aria-label="Open Spotlight Search"
        >
          <OsIcon icon={Search} size="md" className="md:hidden" />
          <OsIcon icon={Search} size="sm" className="hidden md:block" />
          <span className="hidden md:inline">Search</span>
          <kbd className="hidden md:inline font-mono-tabular opacity-75">⌘K</kbd>
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenShortcuts();
          }}
          className="hidden h-7 w-7 items-center justify-center rounded-lg text-[var(--nos-muted)] transition-[transform,background-color,color] duration-150 hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)] active:scale-95 lg:flex"
          title="Keyboard Shortcuts (Ctrl/Cmd + / or ?)"
          aria-label="Keyboard Shortcuts"
        >
          <OsIcon icon={Keyboard} size="sm" />
        </button>

        <div className="hidden md:flex items-center">
          <WeatherWidget
            open={weatherOpen}
            onToggle={onToggleWeather}
            weatherSettings={settings.weather}
            onUpdateSettings={onUpdateSettings}
            onNotify={onNotify}
          />
        </div>

        {/* Grouped Quick Settings Control Center */}
        <div className="relative hidden md:block" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={onToggleControl}
            aria-expanded={controlOpen}
            aria-haspopup="dialog"
            aria-label="Quick Settings"
            title="Quick Settings (Sound, Theme, Glass, Density, Motion)"
            className={`flex h-7 w-7 items-center justify-center rounded-lg transition-[transform,background-color,color] duration-150 active:scale-95 ${
              controlOpen
                ? 'bg-[var(--nos-primary)]/20 text-[var(--nos-primary)]'
                : 'text-[var(--nos-muted)] hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]'
            }`}
          >
            <OsIcon icon={SlidersHorizontal} size="sm" />
          </button>
          <ControlCenter
            open={controlOpen}
            online={online}
            settings={settings}
            focusedWindow={focusedWindow}
            installPrompt={installPrompt}
            isStandalone={isStandalone}
            onUpdateSettings={onUpdateSettings}
            onOpenClipboard={onOpenClipboard}
            onOpenShortcuts={onOpenShortcuts}
            onTriggerInstall={onTriggerInstall}
            onTileWindows={onTileWindows}
            onResetAllBounds={onResetAllBounds}
            onOpenApp={onOpenApp}
            onNotify={onNotify}
            onClose={onToggleControl}
          />
        </div>

        <div className="hidden lg:flex items-center">
          <BatteryWidget onSelectProfile={(p) => void onUpdateSettings({ powerProfile: p })} />
        </div>
        <button
          type="button"
          onClick={() => agentBroker.lockSession('Locked from Top Bar')}
          className="hidden h-7 w-7 items-center justify-center rounded-lg text-[var(--nos-muted)] transition-colors hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)] lg:flex"
          title="Lock Session (Pauses AI Agents)"
          aria-label="Lock Session"
        >
          <OsIcon icon={Lock} size="sm" />
        </button>

        {/* Notifications (desktop/tablet; mobile accesses inside overflow drawer) */}
        <div className="relative hidden md:block" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={onToggleNotif}
            className={`relative flex h-7 w-7 items-center justify-center rounded-lg transition-[transform,background-color,color] duration-150 active:scale-95 ${
              notifOpen
                ? 'bg-[var(--nos-primary)]/20 text-[var(--nos-primary)]'
                : 'text-[var(--nos-muted)] hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]'
            }`}
            title="Notifications"
            aria-label={`Notifications (${totalUnread} unread)`}
          >
            <Bell className="h-3.5 w-3.5" />
            {totalUnread > 0 && (
              <span className="font-mono-tabular absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white shadow">
                {formatBadgeCount(totalUnread)}
              </span>
            )}
          </button>
          {notifOpen && (
            <div className="nos-glass-strong nos-panel-enter fixed inset-x-3 top-[calc(var(--nos-topbar-h)+env(safe-area-inset-top,0px)+8px)] z-[75] mx-auto flex max-h-[calc(100vh-76px)] w-auto max-w-[340px] flex-col overflow-hidden rounded-2xl p-3 text-xs shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-9 sm:mx-0 sm:w-80 sm:max-w-[92vw]">
              <div className="flex shrink-0 items-center justify-between border-b border-[var(--nos-border)] pb-2">
                <span className="font-semibold text-[var(--nos-text)]">
                  Notifications {totalUnread > 0 ? `(${totalUnread})` : ''}
                </span>
                <div className="flex items-center gap-2 text-[11px]">
                  {totalUnread > 0 && (
                    <button
                      type="button"
                      onClick={() => onSetNotifications((prev) => markAllNotificationsRead(prev))}
                      className="text-[var(--nos-primary)] hover:underline"
                    >
                      Mark read
                    </button>
                  )}
                  {notifications.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onSetNotifications([])}
                      className="text-[var(--nos-muted)] hover:text-[var(--nos-text)]"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
              <div className="mt-2 min-h-0 flex-1 max-h-64 space-y-1.5 overflow-y-auto overscroll-contain">
                {notifications.length === 0 ? (
                  <p className="py-6 text-center text-[11px] text-[var(--nos-muted)]">
                    No recent alerts. Background syncs, timers, and system notices appear here.
                  </p>
                ) : (
                  notifications.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        onSetNotifications((prev) => markAppNotificationsRead(prev, n.appId));
                        onOpenApp(n.appId);
                      }}
                      className={`flex w-full items-start gap-2.5 rounded-xl p-2 text-left transition-colors ${
                        n.read ? 'opacity-70 hover:bg-[var(--nos-fill)]' : 'bg-[var(--nos-fill)] hover:bg-[var(--nos-fill-hover)]'
                      }`}
                    >
                      <AppIconBadge appId={n.appId} size="xs" className="mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-semibold">{n.title}</span>
                          <span className="font-mono-tabular shrink-0 text-[10px] text-[var(--nos-muted)]">
                            {new Date(n.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--nos-muted)]">{n.message}</p>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Clock & Focus Timer Popover */}
        <div className="relative" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={onToggleClock}
            className={`flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 text-[11.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nos-focus-ring)] md:h-7 md:min-h-0 md:rounded-lg md:px-2 md:text-[11px] ${
              clockOpen
                ? 'bg-[var(--nos-primary)]/20 text-[var(--nos-primary)]'
                : 'text-[var(--nos-text)] hover:bg-[var(--nos-fill-hover)]'
            }`}
            title="Clock, Calendar (AD + BS), Regions & Focus Timer"
          >
            {timerState.countdownRunning && (
              <span className="inline-flex items-center gap-1 text-[var(--nos-primary)] font-mono-tabular">
                <OsIcon icon={Timer} size="sm" />
                {formatDurationClock(timerState.countdownRemainingSec)}
                <span className="opacity-50">·</span>
              </span>
            )}
            {bsToday && !isMobile && (
              <span className="hidden xl:inline font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                {formatBsDate(bsToday, true)} ·
              </span>
            )}
            <span className="font-mono-tabular">{clockStr}</span>
          </button>
          {clockOpen && (
            <ClockPanel
              now={clock}
              settings={settings}
              onUpdateSettings={onUpdateSettings}
              onOpenApp={onOpenApp}
            />
          )}
        </div>

        {/* Mobile Overflow Drawer Trigger */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setMobileDrawerOpen(true);
          }}
          aria-expanded={mobileDrawerOpen}
          aria-haspopup="dialog"
          aria-label="Open system drawer"
          className="relative flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[var(--nos-text)] transition-colors hover:bg-[var(--nos-fill-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nos-focus-ring)] md:hidden"
        >
          <OsIcon icon={MoreHorizontal} size="lg" />
          {totalUnread > 0 && (
            <span
              className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[var(--nos-danger)] ring-2 ring-[var(--nos-bg)]"
              aria-hidden="true"
            />
          )}
        </button>

        {/* User Menu (desktop/tablet; mobile uses overflow drawer) */}
        <div className="relative hidden md:block" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={onToggleUserMenu}
            aria-label="Account menu"
            className={`flex h-7 items-center gap-1.5 whitespace-nowrap rounded-lg px-1.5 text-[11px] font-medium transition-colors sm:px-2 ${
              userMenuOpen ? 'bg-[var(--nos-fill-active)]' : 'bg-[var(--nos-fill)] hover:bg-[var(--nos-fill-hover)]'
            }`}
          >
            <span className="hidden lg:inline">{user.displayName}</span>
            <AvatarBadge displayName={user.displayName} avatar={settings.avatar} size="xs" />
          </button>
          {userMenuOpen && (
            <div className="nos-glass-strong nos-panel-enter fixed inset-x-3 top-[calc(var(--nos-topbar-h)+env(safe-area-inset-top,0px)+8px)] z-[76] mx-auto max-h-[calc(100vh-76px)] w-auto max-w-[280px] overflow-y-auto overscroll-contain rounded-2xl p-2 shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-9 sm:mx-0 sm:w-56">
              <div className="flex items-center gap-2.5 border-b border-[var(--nos-border)] px-2.5 py-2">
                <AvatarBadge displayName={user.displayName} avatar={settings.avatar} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-semibold">{user.displayName}</div>
                  <div className="font-mono-tabular truncate text-[11px] text-[var(--nos-muted)]">
                    @{user.username} · {user.role}
                  </div>
                </div>
              </div>
              <div className="mt-1 space-y-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => onOpenApp('settings', { tab: 'account' })}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 hover:bg-[var(--nos-fill-hover)]"
                >
                  <span>Avatar, Account &amp; Security</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenApp('security', { tab: 'sensors' })}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 hover:bg-[var(--nos-fill-hover)]"
                >
                  <span>Security &amp; Privacy Guard</span>
                </button>
                <button
                  type="button"
                  onClick={() => agentBroker.lockSession('Locked from User Menu')}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 hover:bg-[var(--nos-fill-hover)]"
                >
                  <span>Lock Session</span>
                  <Lock className="h-3.5 w-3.5 opacity-70" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenApp('settings', { tab: 'region' })}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 hover:bg-[var(--nos-fill-hover)]"
                >
                  <span>Date &amp; Time</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenApp('taskmgr')}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 hover:bg-[var(--nos-fill-hover)]"
                >
                  <span>Task Manager &amp; HAL</span>
                  <Activity className="h-3.5 w-3.5 opacity-70" />
                </button>
                <button
                  type="button"
                  onClick={onOpenClipboard}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 hover:bg-[var(--nos-fill-hover)]"
                >
                  <span>Clipboard History</span>
                  <Clipboard className="h-3.5 w-3.5 opacity-70" />
                </button>
                <button
                  type="button"
                  onClick={onOpenShortcuts}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 hover:bg-[var(--nos-fill-hover)]"
                >
                  <span>Keyboard Shortcuts</span>
                  <Keyboard className="h-3.5 w-3.5 opacity-70" />
                </button>
                {!isStandalone && (
                  <button
                    type="button"
                    onClick={onTriggerInstall}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 hover:bg-[var(--nos-fill-hover)]"
                  >
                    <span>Install nOS App</span>
                    <Download className="h-3.5 w-3.5 opacity-70" />
                  </button>
                )}
                <div className="flex items-center justify-between px-2.5 py-1.5 text-[11px] text-[var(--nos-muted)]">
                  <span>Runtime</span>
                  <span className="font-mono-tabular">{systemInfo?.nodeVersion || 'Standard'}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void onSignOut();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[var(--nos-text-danger)] hover:bg-red-500/15"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>

    <MobileOverflowSheet
      open={mobileDrawerOpen}
      user={user}
      settings={settings}
      isStandalone={isStandalone}
      notifications={notifications}
      totalUnread={totalUnread}
      onClose={() => setMobileDrawerOpen(false)}
      onOpenApp={onOpenApp}
      onUpdateSettings={onUpdateSettings}
      onSetNotifications={onSetNotifications}
      onOpenClipboard={onOpenClipboard}
      onOpenShortcuts={onOpenShortcuts}
      onTriggerInstall={onTriggerInstall}
      onSignOut={onSignOut}
    />
    </>
  );
};
