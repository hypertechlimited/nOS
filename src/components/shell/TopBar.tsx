import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  ChevronLeft,
  Clipboard,
  Download,
  Keyboard,
  LogOut,
  Search,
  Timer,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { adToBs, formatBsDate } from '../../lib/bsDate';
import { formatBadgeCount, markAllNotificationsRead, markAppNotificationsRead } from '../../lib/notifications';
import { formatDurationClock, timerService } from '../../services/timerService';
import {
  DEFAULT_LOCALE,
  type AppId,
  type OsNotificationItem,
  type PublicUser,
  type SystemInfo,
  type UserSettings,
  type WindowLaunchArgs,
  type WindowState,
} from '../../types/os';
import { AppIconBadge } from '../AppIconBadge';
import { AvatarBadge } from '../AvatarBadge';
import { BatteryWidget } from '../BatteryWidget';
import { ClockPanel } from './ClockPanel';

interface TopBarProps {
  user: PublicUser;
  settings: UserSettings;
  systemInfo: SystemInfo | null;
  isMobile: boolean;
  focusedWindow: WindowState | null;
  clock: Date;
  notifications: OsNotificationItem[];
  totalUnread: number;
  installPrompt: any;
  notifOpen: boolean;
  userMenuOpen: boolean;
  clockOpen: boolean;
  onToggleNotif: () => void;
  onToggleUserMenu: () => void;
  onToggleClock: () => void;
  onOpenPalette: () => void;
  onOpenClipboard: () => void;
  onOpenShortcuts: () => void;
  onTriggerInstall: () => void;
  onToggleSound: () => void;
  onMinimizeWindow: (id: string) => void;
  onOpenApp: (appId: AppId, args?: WindowLaunchArgs, opts?: { forceNewWindow?: boolean }) => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => Promise<void>;
  onSetNotifications: React.Dispatch<React.SetStateAction<OsNotificationItem[]>>;
  onSignOut: () => Promise<void>;
}

export const TopBar: React.FC<TopBarProps> = ({
  user,
  settings,
  systemInfo,
  isMobile,
  focusedWindow,
  clock,
  notifications,
  totalUnread,
  installPrompt,
  notifOpen,
  userMenuOpen,
  clockOpen,
  onToggleNotif,
  onToggleUserMenu,
  onToggleClock,
  onOpenPalette,
  onOpenClipboard,
  onOpenShortcuts,
  onTriggerInstall,
  onToggleSound,
  onMinimizeWindow,
  onOpenApp,
  onUpdateSettings,
  onSetNotifications,
  onSignOut,
}) => {
  const [timerState, setTimerState] = useState(() => timerService.getState());

  useEffect(() => {
    return timerService.subscribe(() => setTimerState(timerService.getState()));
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
    <header className="nos-topbar nos-glass-strong fixed inset-x-0 top-0 z-50 flex items-center justify-between border-x-0 border-t-0 px-3">
      <div className="flex min-w-0 items-center gap-2">
        {isMobile && focusedWindow && !focusedWindow.minimized ? (
          <button
            type="button"
            onClick={() => onMinimizeWindow(focusedWindow.id)}
            className="flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium hover:bg-white/10"
          >
            <ChevronLeft className="h-4 w-4" />
            Home
          </button>
        ) : (
          <div className="flex h-7 items-center gap-2 px-1.5 text-xs font-semibold tracking-tight select-none">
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
          </div>
        )}
        {focusedWindow && !focusedWindow.minimized && (
          <span className="max-w-[160px] truncate text-xs text-[var(--nos-muted)] sm:max-w-[280px]">
            {focusedWindow.title}
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onOpenPalette}
          className="hidden h-7 items-center gap-1.5 rounded-lg border border-[var(--nos-border)] bg-white/5 px-2.5 text-[11px] text-[var(--nos-muted)] hover:bg-white/10 hover:text-[var(--nos-text)] sm:inline-flex"
          title="Spotlight Search (Ctrl/Cmd + K)"
        >
          <Search className="h-3 w-3" />
          <span>Search</span>
          <kbd className="font-mono-tabular opacity-70">⌘K</kbd>
        </button>

        {!isMobile && (
          <button
            type="button"
            onClick={onOpenClipboard}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--nos-muted)] hover:bg-white/10 hover:text-[var(--nos-text)]"
            title="Clipboard History (Ctrl+Shift+V)"
            aria-label="Clipboard History"
          >
            <Clipboard className="h-3.5 w-3.5" />
          </button>
        )}

        {!isMobile && (
          <button
            type="button"
            onClick={onToggleSound}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--nos-muted)] hover:bg-white/10 hover:text-[var(--nos-text)]"
            title={settings.soundEnabled ? 'Mute sound' : 'Enable sound'}
          >
            {settings.soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
          </button>
        )}

        {installPrompt && (
          <button
            type="button"
            onClick={onTriggerInstall}
            className="hidden h-7 items-center gap-1 rounded-lg bg-[var(--nos-primary)]/20 px-2 text-[11px] font-medium text-[var(--nos-primary)] hover:bg-[var(--nos-primary)]/30 md:inline-flex"
          >
            <Download className="h-3 w-3" />
            Install
          </button>
        )}

        <BatteryWidget />

        {/* Notifications */}
        <div className="relative" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={onToggleNotif}
            className="relative flex h-7 w-7 items-center justify-center rounded-lg text-[var(--nos-muted)] hover:bg-white/10 hover:text-[var(--nos-text)]"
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
            <div className="nos-glass-strong absolute right-0 top-9 z-[75] flex max-h-[calc(100vh-56px)] w-80 max-w-[92vw] flex-col overflow-hidden rounded-2xl p-3 text-xs shadow-2xl">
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
                        n.read ? 'opacity-70 hover:bg-white/8' : 'bg-white/[0.06] hover:bg-white/12'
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
            className="flex h-7 items-center gap-1.5 rounded-lg px-2 text-[11px] font-medium text-[var(--nos-text)] hover:bg-white/10"
            title="Clock, Calendar (AD + BS), Regions & Focus Timer"
          >
            {timerState.countdownRunning && (
              <span className="inline-flex items-center gap-1 text-[var(--nos-primary)] font-mono-tabular">
                <Timer className="h-3 w-3" />
                {formatDurationClock(timerState.countdownRemainingSec)}
                <span className="opacity-50">·</span>
              </span>
            )}
            {bsToday && !isMobile && (
              <span className="hidden md:inline font-mono-tabular text-[10px] text-[var(--nos-muted)]">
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

        {/* User Menu */}
        <div className="relative" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={onToggleUserMenu}
            className="flex h-7 items-center gap-1.5 rounded-lg bg-white/8 px-2 text-[11px] font-medium hover:bg-white/14"
          >
            <span className="hidden sm:inline">{user.displayName}</span>
            <AvatarBadge displayName={user.displayName} avatar={settings.avatar} size="xs" />
          </button>
          {userMenuOpen && (
            <div className="nos-glass-strong absolute right-0 top-9 max-h-[calc(100vh-56px)] w-56 overflow-y-auto overscroll-contain rounded-2xl p-2 shadow-2xl">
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
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 hover:bg-white/10"
                >
                  <span>Avatar, Account &amp; Security</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenApp('settings', { tab: 'region' })}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 hover:bg-white/10"
                >
                  <span>Date &amp; Time</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenApp('taskmgr')}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 hover:bg-white/10"
                >
                  <span>Task Manager &amp; HAL</span>
                  <Activity className="h-3.5 w-3.5 opacity-70" />
                </button>
                <button
                  type="button"
                  onClick={onOpenClipboard}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 hover:bg-white/10"
                >
                  <span>Clipboard History</span>
                  <Clipboard className="h-3.5 w-3.5 opacity-70" />
                </button>
                <button
                  type="button"
                  onClick={onOpenShortcuts}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 hover:bg-white/10"
                >
                  <span>Keyboard Shortcuts</span>
                  <Keyboard className="h-3.5 w-3.5 opacity-70" />
                </button>
                <button
                  type="button"
                  onClick={onTriggerInstall}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 hover:bg-white/10"
                >
                  <span>Install nOS App</span>
                  <Download className="h-3.5 w-3.5 opacity-70" />
                </button>
                <div className="flex items-center justify-between px-2.5 py-1.5 text-[11px] text-[var(--nos-muted)]">
                  <span>COI / SAB</span>
                  <span className="font-mono-tabular">{systemInfo?.coiEnabled ? 'Active' : 'Standard'}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void onSignOut();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-red-400 hover:bg-red-500/15"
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
  );
};
