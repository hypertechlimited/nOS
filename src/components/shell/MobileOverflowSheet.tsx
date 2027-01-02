import React, { useEffect } from 'react';
import {
  Activity,
  Bell,
  Clipboard,
  Download,
  Keyboard,
  Lock,
  LogOut,
  Moon,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { formatBadgeCount, markAllNotificationsRead, markAppNotificationsRead } from '../../lib/notifications';
import { getThemeToggleTarget, isLightTheme } from '../../lib/themes';
import { agentBroker } from '../../services/agentBroker';
import type {
  AppId,
  OsNotificationItem,
  PublicUser,
  UiDensity,
  UserSettings,
  WindowLaunchArgs,
} from '../../types/os';
import { AppIconBadge } from '../AppIconBadge';
import { AvatarBadge } from '../AvatarBadge';
import { OsIcon } from '../ui/OsIcon';

interface MobileOverflowSheetProps {
  open: boolean;
  user: PublicUser;
  settings: UserSettings;
  isStandalone: boolean;
  notifications: OsNotificationItem[];
  totalUnread: number;
  onClose: () => void;
  onOpenApp: (appId: AppId, args?: WindowLaunchArgs, opts?: { forceNewWindow?: boolean }) => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => Promise<void>;
  onSetNotifications: React.Dispatch<React.SetStateAction<OsNotificationItem[]>>;
  onOpenClipboard: () => void;
  onOpenShortcuts: () => void;
  onTriggerInstall: () => void;
  onSignOut: () => Promise<void>;
}

const DENSITY_OPTIONS: Array<{ id: UiDensity; label: string }> = [
  { id: 'compact', label: 'Compact' },
  { id: 'default', label: 'Default' },
  { id: 'comfortable', label: 'Relaxed' },
];

export const MobileOverflowSheet: React.FC<MobileOverflowSheetProps> = ({
  open,
  user,
  settings,
  isStandalone,
  notifications,
  totalUnread,
  onClose,
  onOpenApp,
  onUpdateSettings,
  onSetNotifications,
  onOpenClipboard,
  onOpenShortcuts,
  onTriggerInstall,
  onSignOut,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const isLight = isLightTheme(settings.theme);
  const currentDensity: UiDensity = settings.density || 'default';

  const runAction = (fn: () => void) => {
    onClose();
    fn();
  };

  return (
    <div
      className="nos-no-print fixed inset-0 z-[88] flex flex-col justify-end md:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="System drawer"
    >
      <button
        type="button"
        aria-label="Close system drawer"
        onClick={onClose}
        className="absolute inset-0 bg-[var(--nos-scrim)] backdrop-blur-[2px]"
      />

      <div
        className="nos-glass-strong relative z-10 flex max-h-[82vh] flex-col overflow-hidden rounded-t-3xl border border-b-0 border-[var(--nos-border-strong)] shadow-[inset_0_1px_0_var(--nos-rim-highlight),var(--nos-shadow-focused)]"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' }}
      >
        <div className="shrink-0 pt-2.5">
          <div className="mx-auto h-1 w-10 rounded-full bg-[var(--nos-border-strong)]" aria-hidden="true" />
          <div className="flex items-center justify-between gap-2 px-4 pb-2.5 pt-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <AvatarBadge displayName={user.displayName} avatar={settings.avatar} size="sm" />
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-[var(--nos-text)]">
                  {user.displayName}
                </div>
                <div className="font-mono-tabular truncate text-[11px] text-[var(--nos-muted)]">
                  @{user.username} · {user.role}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[var(--nos-muted)] transition-colors hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nos-focus-ring)]"
            >
              <OsIcon icon={X} size="md" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 pb-2">
          {/* Quick toggles */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => void onUpdateSettings({ theme: getThemeToggleTarget(settings.theme) })}
              className="flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-xl border border-[var(--nos-border)] bg-[var(--nos-fill)] px-2 text-[11px] font-medium text-[var(--nos-text)] transition-colors hover:bg-[var(--nos-fill-hover)]"
            >
              <OsIcon icon={isLight ? Moon : Sun} size="md" className="text-[var(--nos-primary)]" />
              <span>{isLight ? 'Dark' : 'Light'}</span>
            </button>
            <button
              type="button"
              onClick={() => void onUpdateSettings({ soundEnabled: !settings.soundEnabled })}
              className={`flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-xl border px-2 text-[11px] font-medium transition-colors ${
                settings.soundEnabled
                  ? 'border-[var(--nos-primary)]/40 bg-[var(--nos-primary-soft)] text-[var(--nos-text)]'
                  : 'border-[var(--nos-border)] bg-[var(--nos-fill)] text-[var(--nos-muted)]'
              }`}
            >
              <OsIcon icon={settings.soundEnabled ? Volume2 : VolumeX} size="md" />
              <span>{settings.soundEnabled ? 'Sound On' : 'Muted'}</span>
            </button>
            <button
              type="button"
              onClick={() => void onUpdateSettings({ reducedMotion: !settings.reducedMotion })}
              className={`flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-xl border px-2 text-[11px] font-medium transition-colors ${
                settings.reducedMotion
                  ? 'border-[var(--nos-primary)]/40 bg-[var(--nos-primary-soft)] text-[var(--nos-text)]'
                  : 'border-[var(--nos-border)] bg-[var(--nos-fill)] text-[var(--nos-muted)]'
              }`}
            >
              <OsIcon icon={Zap} size="md" />
              <span>{settings.reducedMotion ? 'Calm UI' : 'Fluid'}</span>
            </button>
          </div>

          {/* Adaptive Density selector */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-[var(--nos-muted)]">Interface Density</div>
            <div className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] p-1">
              {DENSITY_OPTIONS.map((opt) => {
                const active = currentDensity === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => void onUpdateSettings({ density: opt.id })}
                    className={`min-h-[44px] rounded-lg text-[11.5px] font-medium transition-colors ${
                      active
                        ? 'bg-[var(--nos-primary-container)] text-[var(--nos-on-primary-container)]'
                        : 'text-[var(--nos-muted)] hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Notifications */}
          <div className="space-y-2 border-t border-[var(--nos-border)] pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--nos-text)]">
                <OsIcon icon={Bell} size="sm" className="text-[var(--nos-muted)]" />
                Notifications
                {totalUnread > 0 && (
                  <span className="font-mono-tabular text-[11px] font-normal text-[var(--nos-primary)]">
                    · {formatBadgeCount(totalUnread)} unread
                  </span>
                )}
              </span>
              <div className="flex items-center gap-2 text-[11px]">
                {totalUnread > 0 && (
                  <button
                    type="button"
                    onClick={() => onSetNotifications((prev) => markAllNotificationsRead(prev))}
                    className="min-h-[36px] px-1 text-[var(--nos-primary)] hover:underline"
                  >
                    Mark read
                  </button>
                )}
                {notifications.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onSetNotifications([])}
                    className="min-h-[36px] px-1 text-[var(--nos-muted)] hover:text-[var(--nos-text)]"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {notifications.length === 0 ? (
              <p className="rounded-xl bg-[var(--nos-fill)] px-3 py-4 text-center text-[11.5px] text-[var(--nos-muted)]">
                No recent alerts.
              </p>
            ) : (
              <div className="max-h-44 space-y-1.5 overflow-y-auto overscroll-contain">
                {notifications.slice(0, 6).map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() =>
                      runAction(() => {
                        onSetNotifications((prev) => markAppNotificationsRead(prev, n.appId));
                        onOpenApp(n.appId);
                      })
                    }
                    className={`flex min-h-[48px] w-full items-start gap-2.5 rounded-xl p-2.5 text-left transition-colors ${
                      n.read ? 'bg-[var(--nos-fill)]/60 opacity-75' : 'bg-[var(--nos-fill)] hover:bg-[var(--nos-fill-hover)]'
                    }`}
                  >
                    <AppIconBadge appId={n.appId} size="xs" className="mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-[var(--nos-text)]">{n.title}</span>
                        <span className="font-mono-tabular shrink-0 text-[10px] text-[var(--nos-muted)]">
                          {new Date(n.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--nos-muted)]">{n.message}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* System Actions */}
          <div className="divide-y divide-[var(--nos-border)] border-t border-[var(--nos-border)]">
            <button
              type="button"
              onClick={() => runAction(() => onOpenApp('settings'))}
              className="flex min-h-[48px] w-full items-center gap-3 text-left text-xs font-medium text-[var(--nos-text)] transition-colors hover:text-[var(--nos-primary)]"
            >
              <OsIcon icon={SlidersHorizontal} size="md" className="text-[var(--nos-muted)]" />
              <span>Settings &amp; Personalization</span>
            </button>
            <button
              type="button"
              onClick={() => runAction(() => onOpenApp('security', { tab: 'guard' }))}
              className="flex min-h-[48px] w-full items-center gap-3 text-left text-xs font-medium text-[var(--nos-text)] transition-colors hover:text-[var(--nos-primary)]"
            >
              <OsIcon icon={ShieldCheck} size="md" className="text-[var(--nos-text-success)]" />
              <span>Security &amp; Privacy Guard</span>
            </button>
            <button
              type="button"
              onClick={() => runAction(() => onOpenApp('taskmgr'))}
              className="flex min-h-[48px] w-full items-center gap-3 text-left text-xs font-medium text-[var(--nos-text)] transition-colors hover:text-[var(--nos-primary)]"
            >
              <OsIcon icon={Activity} size="md" className="text-[var(--nos-muted)]" />
              <span>Task Manager &amp; Hardware</span>
            </button>
            <button
              type="button"
              onClick={() => runAction(onOpenClipboard)}
              className="flex min-h-[48px] w-full items-center gap-3 text-left text-xs font-medium text-[var(--nos-text)] transition-colors hover:text-[var(--nos-primary)]"
            >
              <OsIcon icon={Clipboard} size="md" className="text-[var(--nos-muted)]" />
              <span>Clipboard History</span>
            </button>
            <button
              type="button"
              onClick={() => runAction(onOpenShortcuts)}
              className="flex min-h-[48px] w-full items-center gap-3 text-left text-xs font-medium text-[var(--nos-text)] transition-colors hover:text-[var(--nos-primary)]"
            >
              <OsIcon icon={Keyboard} size="md" className="text-[var(--nos-muted)]" />
              <span>Keyboard Shortcuts</span>
            </button>
            {!isStandalone && (
              <button
                type="button"
                onClick={() => runAction(onTriggerInstall)}
                className="flex min-h-[48px] w-full items-center gap-3 text-left text-xs font-medium text-[var(--nos-text)] transition-colors hover:text-[var(--nos-primary)]"
              >
                <OsIcon icon={Download} size="md" className="text-[var(--nos-primary)]" />
                <span>Install nOS App</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => runAction(() => agentBroker.lockSession('Locked from Mobile Drawer'))}
              className="flex min-h-[48px] w-full items-center gap-3 text-left text-xs font-medium text-[var(--nos-text)] transition-colors hover:text-[var(--nos-primary)]"
            >
              <OsIcon icon={Lock} size="md" className="text-[var(--nos-muted)]" />
              <span>Lock Session</span>
            </button>
            <button
              type="button"
              onClick={() => runAction(() => void onSignOut())}
              className="flex min-h-[48px] w-full items-center gap-3 text-left text-xs font-medium text-[var(--nos-text-danger)]"
            >
              <OsIcon icon={LogOut} size="md" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default MobileOverflowSheet;
