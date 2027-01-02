import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Accessibility,
  Clock3,
  Cpu,
  Image as ImageIcon,
  Keyboard,
  Layers,
  Layout,
  Lock,
  Menu,
  Monitor,
  MousePointer2,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Printer,
  RefreshCw,
  Shield,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  UserPlus,
  Volume2,
  Wifi,
  X,
} from 'lucide-react';
import { apiFetch, formatBytes } from '../lib/api';
import { APP_REGISTRY } from '../lib/apps';
import { BS_MONTHS, adPartsToBs, adToBs, bsToAd, formatBsDate, utcDateToIsoAdKey } from '../lib/bsDate';
import {
  buildSeedPalette,
  extractSeedFromWallpaper,
  type SeedPalette,
} from '../lib/colorExtract';
import { isLightTheme } from '../lib/themes';
import {
  TIMEZONE_GROUPS,
  filterTimezones,
  formatRelativeTimezoneDiff,
  formatZoneCity,
  getAllTimezones,
  getTimezoneOffsetInfo,
  type TimezoneGroupId,
} from '../lib/timezones';
import { vfsGetStorageUsage } from '../lib/vfs';
import { AppIconBadge } from '../components/AppIconBadge';
import { AVATAR_GRADIENTS, AVATAR_PRESETS, AvatarBadge } from '../components/AvatarBadge';
import { OsCheckbox, OsSegmented, OsSlider, OsSwitch } from '../components/ui/ExpressiveControls';
import { VectorWallpaper } from '../components/VectorWallpaper';
import { PWAInstallButton } from '../components/shell/PWAInstallButton';
import {
  AccessibilitySettingsSection,
  DisplaySettingsSection,
  KeyboardSettingsSection,
  MouseSettingsSection,
  NativeCapabilitiesGrid,
  PrinterSettingsSection,
  WirelessSettingsSection,
} from '../components/settings/SystemControlSections';
import { AiModelsSection } from '../components/settings/AiModelsSection';
import { AppearanceSection } from '../components/settings/AppearanceSection';
import { DesignSystemSection } from '../components/settings/DesignSystemSection';
import { PrivacySecuritySection } from '../components/settings/PrivacySecuritySection';
import { TypographyMotionSection } from '../components/settings/TypographyMotionSection';
import { createStaticSystemInfo, isStaticMode, NOS_VERSION } from '../lib/staticMode';
import {
  DEFAULT_LOCALE,
  type AppId,
  type AppRuntimeProps,
  type PublicSessionDescriptor,
  type PublicUser,
  type SoundPack,
  type StorageUsageSummary,
  type SystemInfo,
} from '../types/os';

function summarizeUserAgent(ua: string): string {
  const s = ua || '';
  if (!s) return 'Browser session';
  let browser = 'Browser';
  if (/Edg\//i.test(s)) browser = 'Edge';
  else if (/Chrome\//i.test(s)) browser = 'Chrome';
  else if (/Firefox\//i.test(s)) browser = 'Firefox';
  else if (/Safari\//i.test(s)) browser = 'Safari';
  let os = '';
  if (/Windows/i.test(s)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(s)) os = 'macOS';
  else if (/Android/i.test(s)) os = 'Android';
  else if (/iPhone|iPad/i.test(s)) os = 'iOS';
  else if (/Linux/i.test(s)) os = 'Linux';
  return os ? `${browser} on ${os}` : browser;
}

type SectionId =
  | 'appearance'
  | 'design'
  | 'wallpaper'
  | 'display'
  | 'dock'
  | 'wireless'
  | 'mouse'
  | 'keyboard'
  | 'printers'
  | 'sound'
  | 'region'
  | 'accessibility'
  | 'ai'
  | 'privacy'
  | 'runtime'
  | 'account';

function normalizeTabArg(tab?: string): SectionId {
  if (tab === 'datetime' || tab === 'region') return 'region';
  if (tab === 'tokens' || tab === 'design' || tab === 'system-design') return 'design';
  if (tab === 'network' || tab === 'bluetooth' || tab === 'wifi' || tab === 'wireless') return 'wireless';
  if (tab === 'printer' || tab === 'printers' || tab === 'devices') return 'printers';
  if (tab === 'a11y' || tab === 'accessibility') return 'accessibility';
  if (tab === 'ai' || tab === 'llm' || tab === 'models' || tab === 'byok' || tab === 'bot') return 'ai';
  if (tab === 'security' || tab === 'privacy' || tab === 'agent') return 'privacy';
  if (tab === 'trackpad' || tab === 'mouse') return 'mouse';
  if (tab === 'input' || tab === 'keyboard') return 'keyboard';
  if (tab === 'brightness' || tab === 'display') return 'display';
  if (
    tab === 'appearance' ||
    tab === 'design' ||
    tab === 'wallpaper' ||
    tab === 'sound' ||
    tab === 'dock' ||
    tab === 'runtime' ||
    tab === 'account'
  ) {
    return tab;
  }
  return 'appearance';
}

const BASE_URL = import.meta.env.BASE_URL || '/';
const WALLPAPERS = [
  { id: 'orbital', label: 'nOS Orbital Vector', url: 'vector:orbital', isVector: true },
  { id: 'horizon', label: 'Horizon', url: `${BASE_URL}wallpapers/horizon.jpg`, isVector: false },
  { id: 'aurora', label: 'Aurora', url: `${BASE_URL}wallpapers/aurora.jpg`, isVector: false },
  { id: 'dune', label: 'Dune', url: `${BASE_URL}wallpapers/dune.jpg`, isVector: false },
];

export const SettingsApp: React.FC<AppRuntimeProps> = ({
  args,
  user,
  settings,
  layoutMode,
  updateSettings,
  openApp,
  notify,
  playSound,
  onSignOut,
}) => {
  const [section, setSection] = useState<SectionId>(() => normalizeTabArg(args?.tab));
  const [mobileMenu, setMobileMenu] = useState(false);
  const [sysInfo, setSysInfo] = useState<SystemInfo | null>(null);
  const [quota, setQuota] = useState<{ usage: number; quota: number } | null>(null);
  const [vfsUsage, setVfsUsage] = useState<StorageUsageSummary | null>(null);
  const [liveNow, setLiveNow] = useState(() => new Date());
  const [convAdDate, setConvAdDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [convBsYear, setConvBsYear] = useState(2083);
  const [convBsMonth, setConvBsMonth] = useState(9);
  const [convBsDay, setConvBsDay] = useState(14);
  const [regionGroup, setRegionGroup] = useState<TimezoneGroupId>('all');
  const [regionQuery, setRegionQuery] = useState('');

  // Account & Admin states
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [adminUsers, setAdminUsers] = useState<PublicUser[]>([]);
  const [allowReg, setAllowReg] = useState(false);
  const [newUserName, setNewUserName] = useState('');
  const [newUserPass, setNewUserPass] = useState('');
  const [sessions, setSessions] = useState<PublicSessionDescriptor[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const avatarUploadRef = useRef<HTMLInputElement | null>(null);
  const wallpaperUploadRef = useRef<HTMLInputElement | null>(null);
  const [extractedSeed, setExtractedSeed] = useState<SeedPalette>(() =>
    buildSeedPalette('#6da8ff', isLightTheme(settings.theme))
  );

  const isMobile = layoutMode === 'mobile';
  const locale = settings.locale || DEFAULT_LOCALE;

  useEffect(() => {
    let cancelled = false;
    void extractSeedFromWallpaper(settings.wallpaper, settings.theme).then((p) => {
      if (!cancelled) setExtractedSeed(p);
    });
    return () => {
      cancelled = true;
    };
  }, [settings.wallpaper, settings.theme]);

  useEffect(() => {
    if (args?.tab) {
      setSection(normalizeTabArg(args.tab));
    }
  }, [args?.tab]);

  useEffect(() => {
    if (section !== 'region') return;
    setLiveNow(new Date());
    const id = window.setInterval(() => setLiveNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, [section]);

  useEffect(() => {
    if (isStaticMode()) {
      setSysInfo(createStaticSystemInfo());
    } else {
      apiFetch<SystemInfo>('/api/system/info')
        .then(setSysInfo)
        .catch(() => setSysInfo(createStaticSystemInfo()));
    }
    vfsGetStorageUsage().then(setVfsUsage).catch(() => {});
    if (navigator.storage?.estimate) {
      navigator.storage.estimate().then((e) => {
        setQuota({ usage: e.usage || 0, quota: e.quota || 0 });
      }).catch(() => {});
    }
  }, []);

  const loadAdminUsers = useCallback(async () => {
    if (user.role !== 'admin' || isStaticMode()) return;
    try {
      const data = await apiFetch<{ users: PublicUser[]; allowRegistration: boolean }>('/api/admin/users');
      setAdminUsers(data.users);
      setAllowReg(data.allowRegistration);
    } catch {
      // ignore
    }
  }, [user.role]);

  const loadSessions = useCallback(async () => {
    if (isStaticMode()) {
      setSessions([]);
      return;
    }
    setSessionsLoading(true);
    try {
      const data = await apiFetch<{ sessions: PublicSessionDescriptor[] }>('/api/sessions');
      setSessions(data.sessions);
    } catch {
      setSessions([]);
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (section === 'account') {
      void loadAdminUsers();
      void loadSessions();
    }
  }, [section, loadAdminUsers, loadSessions]);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwBusy(true);
    try {
      await apiFetch('/api/auth/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      notify('Password updated and other sessions revoked.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Password change failed.', 'error');
    } finally {
      setPwBusy(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({ username: newUserName, password: newUserPass, role: 'user' }),
      });
      setNewUserName('');
      setNewUserPass('');
      notify('Account created.', 'success');
      loadAdminUsers();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not create account.', 'error');
    }
  };

  const togglePin = (id: AppId) => {
    const pinned = settings.pinnedApps.includes(id)
      ? settings.pinnedApps.filter((a) => a !== id)
      : [...settings.pinnedApps, id];
    updateSettings({ pinnedApps: pinned });
  };

  const handleUploadAvatar = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      notify('Please pick a PNG, JPG, or WebP image.', 'warning', 'settings');
      return;
    }
    try {
      const url = URL.createObjectURL(file);
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Could not decode avatar image.'));
        img.src = url;
      });
      const size = 128;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable.');
      const minSide = Math.min(img.width, img.height);
      const sx = (img.width - minSide) / 2;
      const sy = (img.height - minSide) / 2;
      ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
      URL.revokeObjectURL(url);
      const dataUrl = canvas.toDataURL('image/webp', 0.85);
      await updateSettings({ avatar: { kind: 'custom', value: dataUrl } });
      notify('Updated profile avatar.', 'success', 'settings');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to upload avatar.', 'error', 'settings');
    }
  };

  const navGroups: Array<{
    title: string;
    items: Array<{ id: SectionId; label: string; icon: React.ComponentType<{ className?: string }> }>;
  }> = [
    {
      title: 'Personalize',
      items: [
        { id: 'appearance', label: 'Appearance', icon: Palette },
        { id: 'design', label: 'Design System', icon: Layers },
        { id: 'wallpaper', label: 'Wallpaper', icon: ImageIcon },
        { id: 'display', label: 'Display', icon: Sun },
        { id: 'dock', label: 'Desktop & Dock', icon: Layout },
      ],
    },
    {
      title: 'Hardware & Input',
      items: [
        { id: 'wireless', label: 'Wireless & Devices', icon: Wifi },
        { id: 'mouse', label: 'Mouse & Trackpad', icon: MousePointer2 },
        { id: 'keyboard', label: 'Keyboard & Input', icon: Keyboard },
        { id: 'printers', label: 'Printers & Media', icon: Printer },
        { id: 'sound', label: 'Sound', icon: Volume2 },
      ],
    },
    {
      title: 'System',
      items: [
        { id: 'region', label: 'Date & Time', icon: Clock3 },
        { id: 'accessibility', label: 'Accessibility & Alerts', icon: Accessibility },
        { id: 'ai', label: 'AI & Models (BYOK)', icon: Sparkles },
        { id: 'privacy', label: 'Privacy & Agent Guard', icon: Lock },
        { id: 'runtime', label: 'Runtime & PWA', icon: Cpu },
        { id: 'account', label: 'Avatar & Account', icon: Shield },
      ],
    },
  ];
  const navItems = navGroups.flatMap((g) => g.items);
  const sidebarCollapsed = !isMobile && Boolean(settings.collapsedSettingsSidebar);

  const renderNav = () => (
    <div className={sidebarCollapsed ? 'space-y-2 p-2' : 'space-y-3 p-3'}>
      {!isMobile && (
        <button
          type="button"
          onClick={() => void updateSettings({ collapsedSettingsSidebar: !sidebarCollapsed })}
          className={`flex w-full items-center rounded-xl py-1.5 text-[11px] font-medium text-[var(--nos-muted)] transition-colors hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)] ${
            sidebarCollapsed ? 'justify-center px-0' : 'justify-between px-3'
          }`}
          title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={sidebarCollapsed ? 'Expand Settings sidebar' : 'Collapse Settings sidebar'}
        >
          {!sidebarCollapsed && <span>Menu</span>}
          {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>
      )}
      {navGroups.map((group) => (
        <div key={group.title} className="space-y-0.5">
          {!sidebarCollapsed && (
            <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--nos-muted)]/75">
              {group.title}
            </div>
          )}
          {group.items.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                aria-label={item.label}
                onClick={() => {
                  setSection(item.id);
                  setMobileMenu(false);
                }}
                className={`flex w-full items-center rounded-xl text-left text-xs font-medium transition-colors nos-touch-target ${
                  sidebarCollapsed ? 'justify-center px-0 py-2' : 'gap-2.5 px-3 py-1.5'
                } ${
                  active
                    ? 'bg-[var(--nos-primary-soft)] text-[var(--nos-text)]'
                    : 'text-[var(--nos-muted)] hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );

  return (
    <div className="relative flex h-full min-h-0 w-full overflow-hidden">
      {!isMobile && (
        <aside
          className={`min-h-0 shrink-0 overflow-y-auto overscroll-contain border-r border-[var(--nos-border)] bg-[var(--nos-input-bg)] pb-4 transition-[width] duration-200 ${
            sidebarCollapsed ? 'w-14' : 'w-52'
          }`}
        >
          {renderNav()}
        </aside>
      )}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {isMobile && (
          <div className="flex shrink-0 items-center justify-between border-b border-[var(--nos-border)] px-3 py-2">
            <button type="button" onClick={() => setMobileMenu(true)} className="nos-btn py-1.5 text-xs">
              <Menu className="h-4 w-4" />
              {navItems.find((n) => n.id === section)?.label}
            </button>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 pb-10 space-y-6">
          {section === 'appearance' && (
            <AppearanceSection
              settings={settings}
              extractedSeed={extractedSeed}
              updateSettings={updateSettings}
            />
          )}

          {section === 'design' && (
            <DesignSystemSection
              settings={settings}
              extractedSeed={extractedSeed}
              updateSettings={updateSettings}
            />
          )}

          {section === 'wallpaper' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold">Wallpaper</h2>
                  <p className="mt-0.5 text-xs text-[var(--nos-muted)]">
                    Pick a built-in backdrop or upload your own image to extract its seed color palette automatically.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={wallpaperUploadRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      const url = URL.createObjectURL(file);
                      const img = new Image();
                      img.onload = () => {
                        const maxW = 960;
                        let scale = Math.min(1, maxW / img.width);
                        const canvas = document.createElement('canvas');
                        const ctx = canvas.getContext('2d');
                        if (ctx) {
                          let dataUrl = '';
                          for (let attempt = 0; attempt < 4; attempt += 1) {
                            canvas.width = Math.max(160, Math.round(img.width * scale));
                            canvas.height = Math.max(90, Math.round(img.height * scale));
                            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                            dataUrl = canvas.toDataURL('image/jpeg', Math.max(0.45, 0.76 - attempt * 0.1));
                            if (dataUrl.length <= 48_000) break;
                            scale *= 0.75;
                          }
                          void updateSettings({ wallpaper: dataUrl, seedMode: 'wallpaper' });
                          notify('Applied custom wallpaper and extracted seed color.', 'success', 'settings');
                        }
                        URL.revokeObjectURL(url);
                      };
                      img.onerror = () => {
                        URL.revokeObjectURL(url);
                        notify('Could not read image file.', 'error', 'settings');
                      };
                      img.src = url;
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => wallpaperUploadRef.current?.click()}
                    className="nos-btn text-xs"
                  >
                    <Upload className="h-3.5 w-3.5" /> Upload Image
                  </button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {WALLPAPERS.map((wp) => (
                  <button
                    key={wp.id}
                    type="button"
                    onClick={() => updateSettings({ wallpaper: wp.url })}
                    className={`nos-card-spring overflow-hidden rounded-2xl border ${
                      settings.wallpaper === wp.url
                        ? 'border-[var(--nos-primary)] ring-2 ring-[var(--nos-primary)]/40'
                        : 'border-[var(--nos-border)] hover:border-white/30'
                    }`}
                  >
                    {wp.isVector ? (
                      <div className="relative h-28 w-full overflow-hidden">
                        <VectorWallpaper wallpaper="vector:orbital" theme={settings.theme} />
                      </div>
                    ) : (
                      <img src={wp.url} alt={wp.label} className="h-28 w-full object-cover" />
                    )}
                    <div className="px-3 py-2 text-left text-xs font-medium">{wp.label}</div>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] px-4 py-3 text-xs">
                <div className="flex items-center gap-2.5">
                  <span
                    className="h-6 w-6 rounded-full border border-white/25"
                    style={{ background: extractedSeed.primary }}
                  />
                  <span
                    className="h-6 w-6 -ml-3 rounded-full border border-white/25"
                    style={{ background: extractedSeed.accent }}
                  />
                  <div>
                    <div className="font-semibold">Extracted Seed Palette</div>
                    <div className="font-mono-tabular text-[10.5px] text-[var(--nos-muted)]">
                      {extractedSeed.seedHex.toUpperCase()} → Primary {extractedSeed.primary.toUpperCase()} · Accent {extractedSeed.accent.toUpperCase()}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void updateSettings({
                      seedMode: settings.seedMode === 'wallpaper' ? 'theme' : 'wallpaper',
                      seedColor: extractedSeed.seedHex,
                    })
                  }
                  className={`nos-btn text-[11px] ${settings.seedMode === 'wallpaper' ? 'nos-btn-primary' : ''}`}
                >
                  {settings.seedMode === 'wallpaper' ? 'Active on System' : 'Apply Wallpaper Colors'}
                </button>
              </div>
            </div>
          )}

          {section === 'region' && (() => {
            const tzOpt = locale.region === 'local' ? undefined : locale.region;
            const liveBs = adToBs(liveNow, tzOpt);
            const [adY, adM, adD] = convAdDate.split('-').map(Number);
            const convertedBs = adY && adM && adD ? adPartsToBs(adY, adM, adD) : null;
            const convertedAd = bsToAd(convBsYear, convBsMonth, convBsDay);
            const allZones = getAllTimezones(liveNow);
            const visibleZones = filterTimezones(allZones, regionGroup, regionQuery);
            const currentZoneOffset = getTimezoneOffsetInfo(locale.region, liveNow);

            let timeReadout: string;
            try {
              timeReadout = liveNow.toLocaleTimeString([], {
                timeZone: tzOpt,
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
                hour12: locale.hour12,
              });
            } catch {
              timeReadout = liveNow.toLocaleTimeString();
            }
            return (
              <div className="space-y-4 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold">Date &amp; Time</h2>
                    <p className="mt-0.5 text-xs text-[var(--nos-muted)]">
                      Browse all {allZones.length} global IANA regions, set your active timezone, and configure Bikram Sambat (BS).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openApp('clock')}
                    className="nos-btn nos-btn-primary py-1.5 px-3 text-[11px] whitespace-nowrap"
                  >
                    <Clock3 className="h-3.5 w-3.5" /> Open Clock App
                  </button>
                </div>

                {/* Live Clock Preview & Region Picker */}
                <div className="space-y-3 rounded-2xl border border-[var(--nos-border)] bg-[var(--nos-fill)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="font-mono-tabular text-2xl font-semibold tracking-tight text-[var(--nos-text)]">
                        {timeReadout}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--nos-muted)]">
                        {liveNow.toLocaleDateString([], {
                          timeZone: tzOpt,
                          weekday: 'long',
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                        })}
                        {liveBs ? ` · ${formatBsDate(liveBs)} BS` : ''}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-semibold text-[var(--nos-text)]">{formatZoneCity(locale.region)}</div>
                      <div className="font-mono-tabular text-[11px] text-[var(--nos-primary)]">
                        {locale.region === 'local' ? 'Auto' : locale.region} · {currentZoneOffset.offsetLabel}
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-3">
                    <select
                      value={regionGroup}
                      onChange={(e) => setRegionGroup(e.target.value as TimezoneGroupId)}
                      aria-label="Filter continent region"
                      className="nos-input"
                    >
                      {TIMEZONE_GROUPS.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={regionQuery}
                      onChange={(e) => setRegionQuery(e.target.value)}
                      placeholder="Search city, country, UTC+..."
                      aria-label="Search timezones"
                      className="nos-input"
                    />
                    <select
                      value={locale.region}
                      onChange={(e) => updateSettings({ locale: { ...locale, region: e.target.value } })}
                      aria-label="Primary timezone"
                      className="nos-input"
                    >
                      <option value="local">
                        System Local ({getTimezoneOffsetInfo('local', liveNow).offsetLabel})
                      </option>
                      {!visibleZones.some((r) => r.id === locale.region) && locale.region !== 'local' && (
                        <option value={locale.region}>{locale.region}</option>
                      )}
                      {visibleZones.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Instant Toggle Switches for live display preferences */}
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <OsSwitch
                    size="sm"
                    checked={locale.hour12}
                    reducedMotion={settings.reducedMotion}
                    label="12-Hour Clock"
                    onChange={(next) => updateSettings({ locale: { ...locale, hour12: next } })}
                  />
                  <OsSwitch
                    size="sm"
                    checked={locale.showSeconds}
                    reducedMotion={settings.reducedMotion}
                    label="Show Seconds"
                    onChange={(next) => updateSettings({ locale: { ...locale, showSeconds: next } })}
                  />
                  <OsSwitch
                    size="sm"
                    checked={locale.showBsDate}
                    reducedMotion={settings.reducedMotion}
                    label="BS Top Bar Date"
                    onChange={(next) => updateSettings({ locale: { ...locale, showBsDate: next } })}
                  />
                </div>

                {/* All-Regions Multi-select Checkboxes for Pinned World Clocks */}
                <div className="rounded-2xl border border-[var(--nos-border)] bg-[var(--nos-fill)] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold">Pinned World Clocks (Top Bar Popover, up to 4)</div>
                      <div className="text-[11px] text-[var(--nos-muted)]">
                        Showing {visibleZones.length} matching region(s) across {regionGroup === 'all' ? 'all continents' : regionGroup}.
                      </div>
                    </div>
                    <span className="font-mono-tabular text-[11px] text-[var(--nos-primary)]">
                      {locale.worldClocks.length}/4 selected
                    </span>
                  </div>
                  <div className="grid max-h-64 gap-2 overflow-y-auto overscroll-contain pr-1 sm:grid-cols-2">
                    {visibleZones.slice(0, 80).map((r) => {
                      const checked = locale.worldClocks.includes(r.id);
                      const disabled = !checked && locale.worldClocks.length >= 4;
                      return (
                        <div
                          key={r.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-3 py-2"
                        >
                          <div className="min-w-0 flex-1">
                            <OsCheckbox
                              checked={checked}
                              disabled={disabled}
                              reducedMotion={settings.reducedMotion}
                              label={`${r.city} (${r.offsetLabel})`}
                              description={`${r.regionPath} · ${formatRelativeTimezoneDiff(r.id, locale.region, liveNow)}`}
                              onChange={(isChecked) => {
                                const next = isChecked
                                  ? [...locale.worldClocks.filter((x) => x !== r.id), r.id].slice(0, 4)
                                  : locale.worldClocks.filter((x) => x !== r.id);
                                updateSettings({ locale: { ...locale, worldClocks: next } });
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Quick AD <-> BS Converter */}
                <div className="rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4 space-y-3">
                  <div className="font-semibold">Quick AD ↔ BS Date Converter</div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <div className="text-[11px] text-[var(--nos-muted)]">AD Date → BS</div>
                      <input
                        type="date"
                        value={convAdDate}
                        onChange={(e) => setConvAdDate(e.target.value)}
                        className="nos-input py-1.5 text-xs font-mono-tabular"
                      />
                      <div className="font-mono-tabular text-[11px] text-[var(--nos-primary)]">
                        {convertedBs ? `${formatBsDate(convertedBs)} BS (${convertedBs.weekday})` : 'Range: 1943–2039 AD'}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-[11px] text-[var(--nos-muted)]">BS Date → AD</div>
                      <div className="grid grid-cols-3 gap-1.5">
                        <input
                          type="number"
                          min={2000}
                          max={2095}
                          value={convBsYear}
                          onChange={(e) => setConvBsYear(Number(e.target.value))}
                          className="nos-input py-1.5 text-xs font-mono-tabular"
                          aria-label="BS Year"
                        />
                        <select
                          value={convBsMonth}
                          onChange={(e) => setConvBsMonth(Number(e.target.value))}
                          className="nos-input py-1.5 text-xs"
                          aria-label="BS Month"
                        >
                          {BS_MONTHS.map((m, idx) => (
                            <option key={m} value={idx + 1}>
                              {m.slice(0, 3)}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min={1}
                          max={32}
                          value={convBsDay}
                          onChange={(e) => setConvBsDay(Number(e.target.value))}
                          className="nos-input py-1.5 text-xs font-mono-tabular"
                          aria-label="BS Day"
                        />
                      </div>
                      <div className="font-mono-tabular text-[11px] text-[var(--nos-primary)]">
                        {convertedAd ? `${utcDateToIsoAdKey(convertedAd)} AD` : 'Invalid BS date'}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {section === 'sound' && (
            <div className="space-y-4">
              <OsSwitch
                checked={settings.soundEnabled}
                reducedMotion={settings.reducedMotion}
                label="System Sounds"
                description="WebAudio feedback for windows, sync, and notifications"
                onChange={(next) => updateSettings({ soundEnabled: next })}
              />

              <div>
                <div className="mb-1.5 flex justify-between text-xs">
                  <span className="font-medium">Volume</span>
                  <span className="font-mono-tabular text-[var(--nos-muted)]">
                    {Math.round(settings.soundVolume * 100)}%
                  </span>
                </div>
                <OsSlider
                  value={settings.soundVolume}
                  min={0}
                  max={1}
                  step={0.05}
                  ariaLabel="System sound volume"
                  onChange={(v) => updateSettings({ soundVolume: v })}
                />
              </div>

              <div>
                <div className="mb-2 text-xs font-semibold">Sound Pack</div>
                <OsSegmented<SoundPack>
                  value={settings.soundPack}
                  reducedMotion={settings.reducedMotion}
                  onChange={(pack) => updateSettings({ soundPack: pack })}
                  options={[
                    { id: 'crystal', label: 'Crystal' },
                    { id: 'minimal', label: 'Minimal' },
                    { id: 'retro', label: 'Retro' },
                  ]}
                />
              </div>

              <div>
                <div className="mb-2 text-xs font-semibold">Preview Sounds</div>
                <div className="flex flex-wrap gap-2">
                  {(['click', 'open', 'close', 'notify', 'sync', 'trash', 'error'] as const).map((k) => (
                    <button key={k} type="button" onClick={() => playSound(k)} className="nos-btn capitalize text-xs">
                      {k}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {section === 'dock' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-base font-semibold">Dock &amp; Animation Behavior</h2>
                <p className="mt-0.5 text-xs text-[var(--nos-muted)]">Control Dock Trash, spring icon motion, and Desktop Widgets visibility.</p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <div
                    style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
                    className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs"
                  >
                    <span>Show Trash on Dock</span>
                    <OsSwitch
                      size="sm"
                      checked={settings.showDockTrash !== false}
                      reducedMotion={settings.reducedMotion}
                      ariaLabel="Show Trash on Dock"
                      onChange={(v) => updateSettings({ showDockTrash: v })}
                    />
                  </div>
                  <div
                    style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
                    className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs"
                  >
                    <span>Animate Dock &amp; Desktop Icons</span>
                    <OsSwitch
                      size="sm"
                      checked={settings.animateIcons !== false}
                      reducedMotion={settings.reducedMotion}
                      ariaLabel="Animate icons"
                      onChange={(v) => updateSettings({ animateIcons: v })}
                    />
                  </div>
                  <div
                    style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
                    className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs sm:col-span-2"
                  >
                    <span>Show Widgets on Desktop</span>
                    <OsSwitch
                      size="sm"
                      checked={settings.showWidgets !== false}
                      reducedMotion={settings.reducedMotion}
                      ariaLabel="Show desktop widgets"
                      onChange={(v) => updateSettings({ showWidgets: v })}
                    />
                  </div>
                </div>
              </div>

              <div>
                <h2 className="text-base font-semibold">Desktop Widgets</h2>
                <p className="mt-0.5 text-xs text-[var(--nos-muted)]">Pin Notes, Clock, Kernel Monitor, Weather, Tasks, and more.</p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {(
                    [
                      ['notes', 'Quick Notes', 'Sticky notes saved locally'],
                      ['clock', 'Clock & World', 'Live primary & UTC readout'],
                      ['sysmon', 'Kernel Monitor', 'Scheduler, pages & IPC bus'],
                      ['tasks', 'Quick Tasks', 'Daily checkable todo list'],
                      ['weather', 'Weather', 'Live local forecast'],
                      ['calendar', 'Today & BS Date', 'Gregorian + Bikram Sambat'],
                      ['timer', 'Focus Timer', 'Start/pause Pomodoro'],
                      ['battery', 'Battery & Power', 'Charge level indicator'],
                      ['music', 'Now Playing', 'Active media status'],
                    ] as const
                  ).map(([kind, label, desc]) => {
                    const currentWidgets = settings.widgets || [];
                    const existing = currentWidgets.find((w) => w.kind === kind);
                    const enabled = existing ? existing.enabled : ['notes', 'clock', 'sysmon'].includes(kind);
                    const toggleWidget = () => {
                      const defaults = [
                        { id: 'w-notes', kind: 'notes' as const, enabled: true, x: 980, y: 24 },
                        { id: 'w-clock', kind: 'clock' as const, enabled: true, x: 980, y: 236 },
                        { id: 'w-sysmon', kind: 'sysmon' as const, enabled: true, x: 980, y: 374 },
                        { id: 'w-tasks', kind: 'tasks' as const, enabled: false, x: 720, y: 24 },
                        { id: 'w-weather', kind: 'weather' as const, enabled: false, x: 720, y: 240 },
                        { id: 'w-calendar', kind: 'calendar' as const, enabled: false, x: 720, y: 374 },
                        { id: 'w-timer', kind: 'timer' as const, enabled: false, x: 460, y: 24 },
                        { id: 'w-battery', kind: 'battery' as const, enabled: false, x: 460, y: 170 },
                        { id: 'w-music', kind: 'music' as const, enabled: false, x: 460, y: 295 },
                      ];
                      const map = new Map(currentWidgets.map((w) => [w.kind, w]));
                      const merged = defaults.map((d) => {
                        const item = map.get(d.kind) || d;
                        return item.kind === kind ? { ...item, enabled: !enabled } : { ...d, ...item };
                      });
                      updateSettings({ widgets: merged, showWidgets: true });
                    };
                    return (
                      <div
                        key={kind}
                        style={{
                          background: enabled ? 'color-mix(in srgb, var(--nos-primary) 12%, var(--nos-fill))' : 'var(--nos-fill)',
                          borderColor: enabled ? 'var(--nos-primary)' : 'var(--nos-border)',
                        }}
                        className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium">{label}</div>
                          <div className="truncate text-[10.5px] text-[var(--nos-muted)]">{desc}</div>
                        </div>
                        <OsSwitch
                          size="sm"
                          checked={enabled}
                          reducedMotion={settings.reducedMotion}
                          ariaLabel={`Toggle ${label} widget`}
                          onChange={toggleWidget}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div>
                <h2 className="text-base font-semibold">Pinned Dock Apps</h2>
                <p className="mt-0.5 text-xs text-[var(--nos-muted)]">Choose which native apps stay pinned in your bottom dock.</p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {APP_REGISTRY.map((app) => {
                    const pinned = settings.pinnedApps.includes(app.id);
                    return (
                      <div
                        key={app.id}
                        style={{
                          background: pinned ? 'color-mix(in srgb, var(--nos-primary) 12%, var(--nos-fill))' : 'var(--nos-fill)',
                          borderColor: pinned ? 'var(--nos-primary)' : 'var(--nos-border)',
                        }}
                        className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs"
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <AppIconBadge appId={app.id} size="xs" />
                          <span className="truncate">{app.name}</span>
                        </span>
                        <OsSwitch
                          size="sm"
                          checked={pinned}
                          reducedMotion={settings.reducedMotion}
                          ariaLabel={`Pin ${app.name} to Dock`}
                          onChange={() => togglePin(app.id)}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {section === 'display' && (
            <div className="space-y-5">
              <DisplaySettingsSection
                settings={settings}
                updateSettings={updateSettings}
                notify={notify}
                openApp={openApp}
              />
              <TypographyMotionSection settings={settings} updateSettings={updateSettings} />
            </div>
          )}

          {section === 'ai' && <AiModelsSection notify={notify} />}

          {section === 'privacy' && (
            <PrivacySecuritySection
              settings={settings}
              updateSettings={updateSettings}
              notify={notify}
            />
          )}

          {section === 'wireless' && (
            <WirelessSettingsSection
              settings={settings}
              updateSettings={updateSettings}
              notify={notify}
              openApp={openApp}
            />
          )}

          {section === 'mouse' && (
            <MouseSettingsSection
              settings={settings}
              updateSettings={updateSettings}
              notify={notify}
              openApp={openApp}
            />
          )}

          {section === 'keyboard' && (
            <KeyboardSettingsSection
              settings={settings}
              updateSettings={updateSettings}
              notify={notify}
              openApp={openApp}
            />
          )}

          {section === 'printers' && (
            <PrinterSettingsSection
              settings={settings}
              updateSettings={updateSettings}
              notify={notify}
              openApp={openApp}
            />
          )}

          {section === 'accessibility' && (
            <AccessibilitySettingsSection
              settings={settings}
              updateSettings={updateSettings}
              notify={notify}
              openApp={openApp}
            />
          )}

          {section === 'runtime' && (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold">Runtime &amp; PWA</h2>
                  <p className="mt-0.5 text-xs text-[var(--nos-muted)]">
                    Install nOS as a standalone app and inspect native browser &amp; storage capabilities.
                  </p>
                </div>
                <PWAInstallButton label="Install nOS" />
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {[
                  ['nOS Version', sysInfo?.version || NOS_VERSION],
                  ['Node Runtime', sysInfo?.nodeVersion || '—'],
                  ['Cross-Origin Isolated (COI)', typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated ? 'Active' : 'Disabled (ENABLE_COI=true to enable)'],
                  ['SharedArrayBuffer', typeof SharedArrayBuffer !== 'undefined' ? 'Available' : 'Requires COI'],
                  ['WebGPU', typeof navigator !== 'undefined' && 'gpu' in navigator ? 'Available' : 'Canvas2D Fallback'],
                  ['OPFS Storage', typeof navigator !== 'undefined' && Boolean(navigator.storage?.getDirectory) ? 'Supported' : 'Unavailable'],
                  ['Origin Quota', quota ? `${formatBytes(quota.usage)} / ${formatBytes(quota.quota)}` : 'Unknown'],
                  ['Service Worker', 'serviceWorker' in navigator ? 'Supported' : 'Unavailable'],
                  ['View Transitions API', 'startViewTransition' in document ? 'Supported' : 'Instant Fallback'],
                  ['Async Clipboard API', typeof navigator.clipboard?.writeText === 'function' ? 'Supported' : 'Fallback'],
                  ['Window Management API', 'getScreenDetails' in window ? ((window.screen as any).isExtended ? 'Multi-Screen Extended' : 'Single Screen Ready') : 'Standard'],
                ].map(([label, val]) => (
                  <div key={label} className="rounded-xl border border-[var(--nos-border)] bg-white/[0.03] p-3">
                    <div className="text-[11px] text-[var(--nos-muted)]">{label}</div>
                    <div className="mt-0.5 font-mono-tabular font-medium">{val}</div>
                  </div>
                ))}
              </div>

              <NativeCapabilitiesGrid />

              {vfsUsage && (
                <div className="rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">Home Storage Usage</h3>
                    <span className="font-mono-tabular text-[11px] text-[var(--nos-muted)]">
                      {formatBytes(vfsUsage.totalBytes)} across {vfsUsage.fileCount} files
                    </span>
                  </div>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {vfsUsage.breakdown.map((b) => (
                      <div key={b.folder} className="flex items-center justify-between rounded-xl border border-[var(--nos-border)] px-3 py-2">
                        <span className="font-medium">{b.folder}</span>
                        <span className="font-mono-tabular text-[11px] text-[var(--nos-muted)]">
                          {formatBytes(b.bytes)} · {b.files} files
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {section === 'account' && (
            <div className="space-y-5 text-xs">
              <input
                ref={avatarUploadRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleUploadAvatar(file);
                  e.target.value = '';
                }}
              />

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4">
                <div className="flex items-center gap-3">
                  <AvatarBadge displayName={user.displayName} avatar={settings.avatar} size="lg" />
                  <div>
                    <div className="text-sm font-semibold">{user.displayName}</div>
                    <div className="font-mono-tabular text-[var(--nos-muted)]">@{user.username} · Role: {user.role}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => avatarUploadRef.current?.click()}
                    className="nos-btn text-xs"
                  >
                    <Upload className="h-3.5 w-3.5" /> Upload Photo
                  </button>
                  <button type="button" onClick={onSignOut} className="nos-btn nos-btn-danger">
                    Sign Out
                  </button>
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4 space-y-3">
                <h3 className="text-sm font-semibold">Avatar Studio</h3>
                <div>
                  <div className="mb-2 text-[11px] text-[var(--nos-muted)]">Geometric Symbols</div>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                    {AVATAR_PRESETS.map((preset) => {
                      const active = settings.avatar?.kind === 'preset' && settings.avatar?.value === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => void updateSettings({ avatar: { kind: 'preset', value: preset.id } })}
                          className={`flex flex-col items-center gap-1.5 rounded-xl border p-2.5 transition-colors ${
                            active
                              ? 'border-[var(--nos-primary)] bg-[var(--nos-primary)]/15'
                              : 'border-[var(--nos-border)] hover:bg-white/8'
                          }`}
                        >
                          <AvatarBadge
                            displayName={user.displayName}
                            avatar={{ kind: 'preset', value: preset.id }}
                            size="md"
                          />
                          <span className="text-[10px] font-medium">{preset.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="mb-2 text-[11px] text-[var(--nos-muted)]">Initial Monograms</div>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                    {AVATAR_GRADIENTS.map((grad) => {
                      const active = settings.avatar?.kind === 'initials' && settings.avatar?.value === grad.id;
                      return (
                        <button
                          key={grad.id}
                          type="button"
                          onClick={() => void updateSettings({ avatar: { kind: 'initials', value: grad.id } })}
                          className={`flex flex-col items-center gap-1.5 rounded-xl border p-2.5 transition-colors ${
                            active
                              ? 'border-[var(--nos-primary)] bg-[var(--nos-primary)]/15'
                              : 'border-[var(--nos-border)] hover:bg-white/8'
                          }`}
                        >
                          <AvatarBadge
                            displayName={user.displayName}
                            avatar={{ kind: 'initials', value: grad.id }}
                            size="md"
                          />
                          <span className="text-[10px] font-medium">{grad.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <form onSubmit={handlePasswordChange} className="space-y-3 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4">
                <h3 className="text-sm font-semibold">Change Password</h3>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Current password"
                  className="nos-input"
                />
                <input
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (min 8 characters)"
                  className="nos-input"
                />
                <button type="submit" disabled={pwBusy} className="nos-btn nos-btn-primary">
                  {pwBusy ? 'Updating…' : 'Update Password'}
                </button>
              </form>

              <div className="space-y-3 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">Active Sessions</h3>
                    <p className="mt-0.5 text-[11px] text-[var(--nos-muted)]">
                      Manage browsers signed in to your account. Revoking immediately closes live connections.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void loadSessions()}
                      disabled={sessionsLoading || isStaticMode()}
                      className="nos-btn px-2 py-1 text-[11px]"
                    >
                      <RefreshCw className={`h-3 w-3 ${sessionsLoading ? 'animate-spin' : ''}`} /> Refresh
                    </button>
                    {sessions.some((s) => !s.isCurrent) && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await apiFetch<{ revoked: number }>('/api/sessions/revoke-others', {
                              method: 'POST',
                            });
                            notify(`Revoked ${res.revoked} other session(s).`, 'success');
                            void loadSessions();
                          } catch (err) {
                            notify(err instanceof Error ? err.message : 'Unable to revoke sessions.', 'error');
                          }
                        }}
                        className="nos-btn nos-btn-danger px-2.5 py-1 text-[11px]"
                      >
                        Revoke Others
                      </button>
                    )}
                  </div>
                </div>

                {isStaticMode() ? (
                  <p className="text-[11px] text-[var(--nos-muted)]">
                    Session management requires the live nOS server.
                  </p>
                ) : sessionsLoading && sessions.length === 0 ? (
                  <p className="text-[11px] text-[var(--nos-muted)]">Loading sessions…</p>
                ) : sessions.length === 0 ? (
                  <p className="text-[11px] text-[var(--nos-muted)]">No active sessions found.</p>
                ) : (
                  <div className="divide-y divide-[var(--nos-border)] rounded-xl border border-[var(--nos-border)]">
                    {sessions.map((s) => (
                      <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Monitor className="h-4 w-4 shrink-0 text-[var(--nos-muted)]" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-xs font-medium">
                              <span className="truncate">{summarizeUserAgent(s.userAgent)}</span>
                              {s.isCurrent && (
                                <span className="text-[10px] font-semibold text-emerald-400">Current</span>
                              )}
                            </div>
                            <div className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                              ID {s.id} · Signed in {new Date(s.createdAt).toLocaleDateString()} · Expires{' '}
                              {new Date(s.expiresAt).toLocaleDateString()}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const res = await apiFetch<{ isCurrent: boolean }>(`/api/sessions/${s.id}`, {
                                method: 'DELETE',
                              });
                              if (res.isCurrent) {
                                await onSignOut();
                                return;
                              }
                              notify('Session revoked.', 'info');
                              void loadSessions();
                            } catch (err) {
                              notify(err instanceof Error ? err.message : 'Unable to revoke session.', 'error');
                            }
                          }}
                          className="nos-btn nos-btn-danger px-2 py-1 text-[11px]"
                        >
                          Revoke
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {user.role === 'admin' && (
                <div className="space-y-3 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">Administrator User Management</h3>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-[var(--nos-muted)]">Allow public sign-ups</span>
                      <OsSwitch
                        size="sm"
                        checked={allowReg}
                        reducedMotion={settings.reducedMotion}
                        ariaLabel="Allow public sign-ups"
                        onChange={async (next) => {
                          await apiFetch('/api/admin/config', {
                            method: 'POST',
                            body: JSON.stringify({ allowRegistration: next }),
                          });
                          setAllowReg(next);
                          notify(`Public registration ${next ? 'enabled' : 'disabled'}.`, 'info');
                        }}
                      />
                    </div>
                  </div>

                  <form onSubmit={handleCreateUser} className="grid gap-2 sm:grid-cols-3">
                    <input
                      type="text"
                      required
                      value={newUserName}
                      onChange={(e) => setNewUserName(e.target.value)}
                      placeholder="username"
                      className="nos-input"
                    />
                    <input
                      type="password"
                      required
                      value={newUserPass}
                      onChange={(e) => setNewUserPass(e.target.value)}
                      placeholder="Password (8+ chars)"
                      className="nos-input"
                    />
                    <button type="submit" className="nos-btn nos-btn-primary">
                      <UserPlus className="h-3.5 w-3.5" /> Add User
                    </button>
                  </form>

                  <div className="space-y-1.5 pt-2">
                    {adminUsers.map((u) => (
                      <div key={u.id} className="flex items-center justify-between rounded-xl border border-[var(--nos-border)] px-3 py-2">
                        <div>
                          <span className="font-medium">{u.displayName}</span>
                          <span className="ml-2 font-mono-tabular text-[var(--nos-muted)]">@{u.username} · {u.role}</span>
                        </div>
                        {u.id !== user.id && (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/admin/users/${u.id}`, { method: 'DELETE' });
                              loadAdminUsers();
                              notify(`Removed @${u.username}.`, 'info');
                            }}
                            className="nos-btn nos-btn-danger py-1 px-2"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Mobile slide-up settings nav sheet */}
      {isMobile && mobileMenu && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/50 backdrop-blur-sm"
          onClick={() => setMobileMenu(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="nos-glass-strong flex max-h-[78vh] w-full flex-col overflow-hidden rounded-t-3xl pb-6"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-[var(--nos-border)] px-4 py-3">
              <span className="text-sm font-semibold">Settings</span>
              <button type="button" onClick={() => setMobileMenu(false)} aria-label="Close settings menu">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {renderNav()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SettingsApp;
