import type { PublicUser, SystemInfo, UserSettings } from '../types/os';

const STATIC_SETTINGS_KEY = 'nos.static.settings.v1';

export const STATIC_MODE_ENV =
  typeof import.meta !== 'undefined' &&
  import.meta.env &&
  import.meta.env.VITE_STATIC_MODE === 'true';

let staticModeActive = STATIC_MODE_ENV;

export function isStaticMode(): boolean {
  return staticModeActive;
}

export function setStaticMode(active: boolean): void {
  staticModeActive = active;
}

export function createStaticGuestUser(): PublicUser {
  return {
    id: 'local-guest',
    username: 'guest',
    displayName: 'Local Workspace',
    role: 'user',
    createdAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
  };
}

export const NOS_VERSION: string =
  typeof __NOS_VERSION__ !== 'undefined' && __NOS_VERSION__ ? __NOS_VERSION__ : '2.0.0';

export function createStaticSystemInfo(): SystemInfo {
  return {
    name: 'nOS',
    version: NOS_VERSION,
    coiEnabled: typeof crossOriginIsolated !== 'undefined' ? crossOriginIsolated : false,
    nodeVersion: 'Static Web',
    authenticated: true,
    uptimeSeconds: Math.round(performance.now() / 1000),
  };
}

export function loadStaticSettings(): Partial<UserSettings> | null {
  try {
    const raw = localStorage.getItem(STATIC_SETTINGS_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as Partial<UserSettings>;
  } catch {
    return null;
  }
}

export function saveStaticSettings(settings: UserSettings): void {
  try {
    localStorage.setItem(STATIC_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}
