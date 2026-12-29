import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AuthGate } from './components/AuthGate';
import { DesktopShell } from './components/DesktopShell';
import { apiFetch } from './lib/api';
import { playOsSound } from './lib/sound';
import {
  createStaticGuestUser,
  createStaticSystemInfo,
  isStaticMode,
  loadStaticSettings,
  saveStaticSettings,
  setStaticMode,
  STATIC_MODE_ENV,
} from './lib/staticMode';
import { migrateUserSettings } from './lib/windowManager';
import {
  DEFAULT_SETTINGS,
  type AuthStatus,
  type PublicUser,
  type SystemInfo,
  type UserSettings,
} from './types/os';

export const App: React.FC = () => {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const settingsRef = useRef<UserSettings>(DEFAULT_SETTINGS);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    const onExpired = () => {
      if (isStaticMode()) return;
      setSessionNotice('Your session expired. Sign in again to resume your workspace.');
      setAuthStatus((prev) =>
        prev
          ? { ...prev, user: null, activeSessions: 0 }
          : { needsSetup: false, allowRegistration: false, user: null, activeSessions: 0 }
      );
      settingsRef.current = DEFAULT_SETTINGS;
      setSettings(DEFAULT_SETTINGS);
    };
    window.addEventListener('nos:session-expired', onExpired);
    return () => window.removeEventListener('nos:session-expired', onExpired);
  }, []);

  const activateStaticWorkspace = useCallback(() => {
    setStaticMode(true);
    const guest = createStaticGuestUser();
    const stored = loadStaticSettings();
    const { settings: migrated } = migrateUserSettings(stored || {});
    settingsRef.current = migrated;
    setSettings(migrated);
    setSystemInfo(createStaticSystemInfo());
    setAuthStatus({
      needsSetup: false,
      allowRegistration: false,
      user: guest,
      activeSessions: 1,
    });
  }, []);

  const loadSettingsForUser = useCallback(async () => {
    if (isStaticMode()) {
      const stored = loadStaticSettings();
      const { settings: migrated } = migrateUserSettings(stored || {});
      settingsRef.current = migrated;
      setSettings(migrated);
      return;
    }
    try {
      const data = await apiFetch<{ settings: Partial<UserSettings> }>('/api/settings');
      const { settings: migrated, migrated: didMigrate } = migrateUserSettings(data.settings);
      settingsRef.current = migrated;
      setSettings(migrated);
      if (didMigrate) {
        apiFetch('/api/settings', {
          method: 'POST',
          body: JSON.stringify({ settings: migrated }),
        }).catch(() => {});
      }
    } catch {
      settingsRef.current = DEFAULT_SETTINGS;
      setSettings(DEFAULT_SETTINGS);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      if (STATIC_MODE_ENV) {
        if (active) {
          activateStaticWorkspace();
          setLoading(false);
        }
        return;
      }
      try {
        const [status, info] = await Promise.all([
          apiFetch<AuthStatus>('/api/auth/status'),
          apiFetch<SystemInfo>('/api/system/info'),
        ]);
        if (!active) return;
        setStaticMode(false);
        setAuthStatus(status);
        setSystemInfo(info);
        if (status.user) {
          await loadSettingsForUser();
        }
      } catch {
        if (!active) return;
        // Static hosting fallback (e.g., GitHub Pages without Express API)
        activateStaticWorkspace();
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [activateStaticWorkspace, loadSettingsForUser]);

  const handleAuthenticated = useCallback(
    async (user: PublicUser) => {
      setSessionNotice(null);
      setAuthStatus((prev) => ({
        needsSetup: false,
        allowRegistration: prev?.allowRegistration ?? false,
        user,
        activeSessions: 1,
      }));
      await loadSettingsForUser();
      playOsSound('login', settingsRef.current);
    },
    [loadSettingsForUser]
  );

  // Pure state update + network persist outside the React updater function
  const updateSettings = useCallback(async (patch: Partial<UserSettings>) => {
    const next: UserSettings = { ...settingsRef.current, ...patch };
    settingsRef.current = next;
    setSettings(next);
    if (isStaticMode()) {
      saveStaticSettings(next);
      return;
    }
    try {
      await apiFetch('/api/settings', {
        method: 'POST',
        body: JSON.stringify({ settings: next }),
      });
    } catch (err) {
      console.warn('Could not persist settings:', err);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    setSessionNotice(null);
    if (isStaticMode()) {
      const guest = createStaticGuestUser();
      setAuthStatus({
        needsSetup: false,
        allowRegistration: false,
        user: guest,
        activeSessions: 1,
      });
      return;
    }
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setAuthStatus((prev) => ({
      needsSetup: false,
      allowRegistration: prev?.allowRegistration ?? false,
      user: null,
      activeSessions: 0,
    }));
    settingsRef.current = DEFAULT_SETTINGS;
    setSettings(DEFAULT_SETTINGS);
  }, []);

  if (loading || !authStatus) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#070b14] text-sm text-[#9aaac4]">
        Starting nOS…
      </div>
    );
  }

  if (!authStatus.user) {
    return (
      <AuthGate
        needsSetup={authStatus.needsSetup}
        allowRegistration={authStatus.allowRegistration}
        wallpaper={DEFAULT_SETTINGS.wallpaper}
        sessionNotice={sessionNotice}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  return (
    <DesktopShell
      user={authStatus.user}
      settings={settings}
      systemInfo={systemInfo}
      updateSettings={updateSettings}
      onSignOut={handleSignOut}
    />
  );
};

export default App;
