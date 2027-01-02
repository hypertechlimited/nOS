import type {
  HalCapabilitiesSnapshot,
  HalLocationReading,
  HalNetworkFetchOptions,
  HalNetworkFetchResult,
  HalTarget,
  NativeDaemonStatus,
  NativeDesktopAppEntry,
  NativeHalHardwareProbe,
  NativeHostProcess,
} from '../types/os';
import { isStaticMode } from '../lib/staticMode';
import { privacyMonitor } from './privacyMonitor';

export interface HalPowerController {
  readonly supported: boolean;
  isWakeLockSupported: () => boolean;
  isWakeLockActive: () => boolean;
  setWakeLock: (enabled: boolean) => Promise<boolean>;
  requestPowerAction?: (action: 'suspend' | 'reboot' | 'shutdown') => Promise<boolean>;
}

export interface HalNetworkController {
  readonly supported: boolean;
  isOnline: () => boolean;
  getConnectionType: () => string | null;
  fetch: (url: string, opts?: HalNetworkFetchOptions) => Promise<HalNetworkFetchResult>;
}

export interface HalLocationOptions {
  precision?: 'exact' | 'coarse';
  highAccuracy?: boolean;
  timeoutMs?: number;
  maximumAgeMs?: number;
}

export interface HalLocationController {
  readonly supported: boolean;
  getCurrentPosition: (opts?: HalLocationOptions) => Promise<HalLocationReading>;
}

export interface HalAudioController {
  readonly supported: boolean;
  getVolume?: () => Promise<number | null>;
  setVolume?: (volume: number) => Promise<boolean>;
}

export interface HalDisplayController {
  readonly supported: boolean;
  getDimensions: () => { width: number; height: number; pixelRatio: number };
}

export interface HalStorageController {
  readonly supported: boolean;
  estimateQuota: () => Promise<{ usageBytes: number | null; quotaBytes: number | null }>;
}

export interface HalPtyController {
  readonly supported: boolean;
}

export interface HalLauncherController {
  readonly supported: boolean;
  launchDesktopApp?: (desktopId: string) => Promise<boolean>;
}

export interface HalAuthController {
  readonly supported: boolean;
  readonly supportsBiometric: boolean;
}

export interface HalNativeController {
  getDaemonStatus: () => Promise<NativeDaemonStatus>;
  listHostProcesses: () => Promise<NativeHostProcess[]>;
  signalHostProcess: (pid: number, signal: string) => Promise<void>;
  reniceHostProcess: (pid: number, nice: number) => Promise<void>;
  probeHardware: () => Promise<NativeHalHardwareProbe | null>;
  listDesktopApps: () => Promise<NativeDesktopAppEntry[]>;
  launchDesktopApp: (desktopId: string) => Promise<number | null>;
  freezeCgroupApp: (appId: string, freeze: boolean) => Promise<void>;
}

export interface PlatformHAL {
  readonly target: HalTarget;
  probeCapabilities: () => Promise<HalCapabilitiesSnapshot>;
  subscribe: (fn: () => void) => () => void;
  power: HalPowerController;
  network: HalNetworkController;
  location: HalLocationController;
  audio: HalAudioController;
  display: HalDisplayController;
  storage: HalStorageController;
  pty: HalPtyController;
  launcher: HalLauncherController;
  auth: HalAuthController;
  native: HalNativeController;
}

export function normalizeLocationReading(
  raw: Omit<HalLocationReading, 'precision'>,
  precision: 'exact' | 'coarse' = 'exact'
): HalLocationReading {
  if (precision === 'coarse') {
    return {
      ...raw,
      latitude: Math.round(raw.latitude * 100) / 100,
      longitude: Math.round(raw.longitude * 100) / 100,
      accuracyMeters: Math.max(1100, raw.accuracyMeters ?? 1100),
      altitudeMeters: null,
      headingDeg: null,
      speedMps: null,
      precision: 'coarse',
    };
  }
  return {
    ...raw,
    precision: 'exact',
  };
}

export function assertSafeClientHttpUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('Invalid URL format.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are permitted.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Embedded URL credentials are not permitted.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    throw new Error('Local or private network addresses are blocked.');
  }
  return parsed;
}

interface TauriInternalsLike {
  invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
}

export function detectHalTarget(): HalTarget {
  const g = globalThis as { __TAURI_INTERNALS__?: TauriInternalsLike; __NOS_LINUX_SESSION__?: boolean };
  if (g.__NOS_LINUX_SESSION__) return 'linux-session';
  if (g.__TAURI_INTERNALS__ && typeof g.__TAURI_INTERNALS__.invoke === 'function') return 'desktop-tauri';
  return 'browser-host';
}

class BrowserHostHAL implements PlatformHAL {
  readonly target: HalTarget;
  private wakeLockSentinel: WakeLockSentinel | null = null;
  private listeners = new Set<() => void>();

  constructor(target: HalTarget = detectHalTarget()) {
    this.target = target;
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden' && this.wakeLockSentinel) {
          this.wakeLockSentinel = null;
          this.emit();
        }
      });
    }
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private async invokeTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T | null> {
    const g = globalThis as { __TAURI_INTERNALS__?: TauriInternalsLike };
    if (typeof g.__TAURI_INTERNALS__?.invoke !== 'function') return null;
    try {
      return (await g.__TAURI_INTERNALS__.invoke(cmd, args)) as T;
    } catch {
      return null;
    }
  }

  power: HalPowerController = {
    get supported() {
      return (
        typeof navigator !== 'undefined' &&
        'wakeLock' in navigator &&
        typeof navigator.wakeLock?.request === 'function'
      );
    },
    isWakeLockSupported: () =>
      typeof navigator !== 'undefined' && 'wakeLock' in navigator && typeof navigator.wakeLock?.request === 'function',
    isWakeLockActive: () => Boolean(this.wakeLockSentinel && !this.wakeLockSentinel.released),
    setWakeLock: async (enabled: boolean) => {
      if (!this.power.isWakeLockSupported()) return false;
      if (!enabled) {
        if (this.wakeLockSentinel) {
          await this.wakeLockSentinel.release().catch(() => {});
          this.wakeLockSentinel = null;
          privacyMonitor.setStateActivity('screen', false, 'HAL Power', 'Wake lock released');
          this.emit();
        }
        return false;
      }
      if (privacyMonitor.isBlocked('screen')) {
        privacyMonitor.recordBlockedAttempt('screen', 'HAL Power', 'Screen Wake Lock blocked by Security policy');
        throw new Error('Screen Wake Lock is blocked in Security settings.');
      }
      if (this.wakeLockSentinel && !this.wakeLockSentinel.released) return true;
      const sentinel = await navigator.wakeLock.request('screen');
      this.wakeLockSentinel = sentinel;
      privacyMonitor.setStateActivity('screen', true, 'HAL Power', 'Display kept awake');
      sentinel.addEventListener('release', () => {
        if (this.wakeLockSentinel === sentinel) {
          this.wakeLockSentinel = null;
          privacyMonitor.setStateActivity('screen', false, 'HAL Power', 'Wake lock released');
          this.emit();
        }
      });
      this.emit();
      return true;
    },
    requestPowerAction: async (action) => {
      if (this.target === 'browser-host' || this.target === 'server-host') return false;
      const res = await this.invokeTauri<{ ok?: boolean }>('nos_power_action', { action });
      return Boolean(res?.ok);
    },
  };

  network: HalNetworkController = {
    supported: true,
    isOnline: () => (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : true),
    getConnectionType: () => {
      const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { connection?: { effectiveType?: string } }) : null;
      return nav?.connection?.effectiveType || null;
    },
    fetch: async (url: string, opts: HalNetworkFetchOptions = {}): Promise<HalNetworkFetchResult> => {
      if (privacyMonitor.isBlocked('network')) {
        privacyMonitor.recordBlockedAttempt('network', 'HAL Network', `Blocked ${url}`);
        throw new Error('Outbound network requests are blocked in Security settings.');
      }
      const parsed = assertSafeClientHttpUrl(url);
      const method = String(opts.method || 'GET').trim().toUpperCase();
      const timeoutMs = Math.max(1000, Math.min(12000, Number(opts.timeoutMs) || 8000));
      const t0 = Date.now();
      privacyMonitor.recordPulse('network', 'HAL Network', `${method} ${parsed.hostname}`, 1600);

      try {
        const proxyRes = await fetch('/api/net/fetch', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'nOS',
          },
          body: JSON.stringify({
            url: parsed.toString(),
            method,
            headers: opts.headers,
            body: opts.body,
            timeoutMs,
          }),
          signal: AbortSignal.timeout(timeoutMs + 1500),
        });

        // Static-host fallback only when /api/net/fetch route does not exist
        if (proxyRes.status !== 404) {
          const payload = (await proxyRes.json().catch(() => null)) as
            | (Omit<HalNetworkFetchResult, 'transport'> & { error?: string })
            | null;
          if (!proxyRes.ok) {
            throw new Error(payload?.error || `Network proxy returned HTTP ${proxyRes.status}.`);
          }
          if (!payload) {
            throw new Error('Empty response from network proxy.');
          }
          return { ...payload, transport: 'server-proxy' };
        }
      } catch (err) {
        if (err instanceof Error && !/Failed to fetch|NetworkError|404/i.test(err.message)) {
          throw err;
        }
      }

      // Direct fetch fallback for static PWA deployments without a Node backend
      const directRes = await fetch(parsed.toString(), {
        method,
        headers: opts.headers,
        body: method !== 'GET' && method !== 'HEAD' ? opts.body : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
      const headers: Record<string, string> = {};
      directRes.headers.forEach((v, k) => {
        headers[k] = v;
      });
      const text = method === 'HEAD' ? '' : await directRes.text();
      const maxLen = 1024 * 1024;
      const truncated = text.length > maxLen;
      return {
        ok: directRes.ok,
        status: directRes.status,
        statusText: directRes.statusText,
        finalUrl: directRes.url || parsed.toString(),
        headers,
        body: truncated ? text.slice(0, maxLen) : text,
        truncated,
        elapsedMs: Date.now() - t0,
        transport: 'direct-fetch',
      };
    },
  };

  location: HalLocationController = {
    get supported() {
      return (
        detectHalTarget() === 'desktop-tauri' ||
        detectHalTarget() === 'linux-session' ||
        (typeof navigator !== 'undefined' && 'geolocation' in navigator && typeof navigator.geolocation?.getCurrentPosition === 'function')
      );
    },
    getCurrentPosition: async (opts: HalLocationOptions = {}): Promise<HalLocationReading> => {
      if (privacyMonitor.isBlocked('location')) {
        privacyMonitor.recordBlockedAttempt('location', 'HAL Location', 'Location request blocked by Security policy');
        throw new Error('Location access is blocked in Security settings.');
      }
      const precision = opts.precision === 'coarse' ? 'coarse' : 'exact';
      const timeoutMs = Math.max(2000, Math.min(20000, Number(opts.timeoutMs) || 10000));
      const stopLoc = privacyMonitor.startActivity('location', 'HAL Location', `Reading ${precision} position`);

      try {
        if (this.target === 'desktop-tauri' || this.target === 'linux-session') {
          const nativeLoc = await this.invokeTauri<{
            latitude?: number;
            longitude?: number;
            accuracyMeters?: number;
            altitudeMeters?: number | null;
            timestamp?: number;
          }>('nos_get_location', { highAccuracy: Boolean(opts.highAccuracy), timeoutMs });
          if (nativeLoc && typeof nativeLoc.latitude === 'number' && typeof nativeLoc.longitude === 'number') {
            return normalizeLocationReading(
              {
                latitude: nativeLoc.latitude,
                longitude: nativeLoc.longitude,
                accuracyMeters: nativeLoc.accuracyMeters ?? null,
                altitudeMeters: nativeLoc.altitudeMeters ?? null,
                headingDeg: null,
                speedMps: null,
                timestamp: nativeLoc.timestamp ?? Date.now(),
                source: this.target === 'linux-session' ? 'linux-geoclue2' : 'tauri-native',
              },
              precision
            );
          }
        }

        if (typeof navigator === 'undefined' || !navigator.geolocation?.getCurrentPosition) {
          throw new Error('Geolocation API is not available on this host.');
        }

        return await new Promise<HalLocationReading>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              resolve(
                normalizeLocationReading(
                  {
                    latitude: pos.coords.latitude,
                    longitude: pos.coords.longitude,
                    accuracyMeters: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
                    altitudeMeters: pos.coords.altitude !== null && Number.isFinite(pos.coords.altitude) ? pos.coords.altitude : null,
                    headingDeg: pos.coords.heading !== null && Number.isFinite(pos.coords.heading) ? pos.coords.heading : null,
                    speedMps: pos.coords.speed !== null && Number.isFinite(pos.coords.speed) ? pos.coords.speed : null,
                    timestamp: pos.timestamp || Date.now(),
                    source: 'browser-geolocation',
                  },
                  precision
                )
              );
            },
            (err) => {
              if (err.code === 1) reject(new Error('Location permission was denied by the user or browser.'));
              else if (err.code === 2) reject(new Error('Location position is currently unavailable.'));
              else if (err.code === 3) reject(new Error('Location request timed out.'));
              else reject(new Error(err.message || 'Unable to acquire location.'));
            },
            {
              enableHighAccuracy: Boolean(opts.highAccuracy && precision === 'exact'),
              timeout: timeoutMs,
              maximumAge: Math.max(0, Number(opts.maximumAgeMs) || 30_000),
            }
          );
        });
      } finally {
        stopLoc();
      }
    },
  };

  audio: HalAudioController = {
    get supported() {
      return typeof window !== 'undefined' && ('AudioContext' in window || 'webkitAudioContext' in window);
    },
  };

  display: HalDisplayController = {
    supported: true,
    getDimensions: () => {
      const win = typeof window !== 'undefined' ? window : null;
      return {
        width: win?.innerWidth || 0,
        height: win?.innerHeight || 0,
        pixelRatio: win?.devicePixelRatio || 1,
      };
    },
  };

  storage: HalStorageController = {
    get supported() {
      return typeof navigator !== 'undefined' && typeof navigator.storage?.estimate === 'function';
    },
    estimateQuota: async () => {
      if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
        return { usageBytes: null, quotaBytes: null };
      }
      try {
        const est = await navigator.storage.estimate();
        return {
          usageBytes: typeof est.usage === 'number' ? est.usage : null,
          quotaBytes: typeof est.quota === 'number' ? est.quota : null,
        };
      } catch {
        return { usageBytes: null, quotaBytes: null };
      }
    },
  };

  private async nativeJson<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'nOS',
        ...(init?.headers || {}),
      },
      ...init,
    });
    const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
    if (!res.ok) {
      throw new Error(data?.error || `Native HAL request failed (HTTP ${res.status})`);
    }
    if (!data) {
      throw new Error('Empty response from native HAL bridge.');
    }
    return data;
  }

  private cachedHaldAvailable = false;

  pty: HalPtyController = {
    get supported() {
      return detectHalTarget() === 'desktop-tauri' || detectHalTarget() === 'linux-session';
    },
  };

  launcher: HalLauncherController = {
    get supported() {
      return detectHalTarget() === 'desktop-tauri' || detectHalTarget() === 'linux-session';
    },
    launchDesktopApp: async (desktopId: string) => {
      const res = await this.invokeTauri<{ ok?: boolean }>('nos_launch_desktop_app', { desktopId });
      if (res?.ok) return true;
      if (isStaticMode()) return false;
      try {
        await this.nativeJson('/api/native/apps/launch', {
          method: 'POST',
          body: JSON.stringify({ desktopId }),
        });
        return true;
      } catch {
        return false;
      }
    },
  };

  auth: HalAuthController = {
    supported: true,
    get supportsBiometric() {
      return detectHalTarget() === 'linux-session';
    },
  };

  native: HalNativeController = {
    getDaemonStatus: async (): Promise<NativeDaemonStatus> => {
      if (isStaticMode()) {
        return {
          available: false,
          binaryInstalled: false,
          socketPath: '',
          version: null,
          error: 'Static/offline mode',
        };
      }
      try {
        const status = await this.nativeJson<NativeDaemonStatus>('/api/native/status');
        this.cachedHaldAvailable = Boolean(status.available);
        return status;
      } catch (err) {
        return {
          available: false,
          binaryInstalled: false,
          socketPath: '',
          version: null,
          error: err instanceof Error ? err.message : 'Unavailable',
        };
      }
    },
    listHostProcesses: async (): Promise<NativeHostProcess[]> => {
      const res = await this.nativeJson<{ processes?: NativeHostProcess[] }>('/api/native/procs');
      return Array.isArray(res.processes) ? res.processes : [];
    },
    signalHostProcess: async (pid: number, signal: string): Promise<void> => {
      await this.nativeJson('/api/native/procs/signal', {
        method: 'POST',
        body: JSON.stringify({ pid, signal }),
      });
    },
    reniceHostProcess: async (pid: number, nice: number): Promise<void> => {
      await this.nativeJson('/api/native/procs/renice', {
        method: 'POST',
        body: JSON.stringify({ pid, nice }),
      });
    },
    probeHardware: async (): Promise<NativeHalHardwareProbe | null> => {
      if (isStaticMode()) return null;
      try {
        return await this.nativeJson<NativeHalHardwareProbe>('/api/native/hal');
      } catch {
        return null;
      }
    },
    listDesktopApps: async (): Promise<NativeDesktopAppEntry[]> => {
      const res = await this.nativeJson<{ apps?: NativeDesktopAppEntry[] }>('/api/native/apps');
      return Array.isArray(res.apps) ? res.apps : [];
    },
    launchDesktopApp: async (desktopId: string): Promise<number | null> => {
      const res = await this.nativeJson<{ pid?: number }>('/api/native/apps/launch', {
        method: 'POST',
        body: JSON.stringify({ desktopId }),
      });
      return typeof res.pid === 'number' ? res.pid : null;
    },
    freezeCgroupApp: async (appId: string, freeze: boolean): Promise<void> => {
      await this.nativeJson('/api/native/cgroup/freeze', {
        method: 'POST',
        body: JSON.stringify({ appId, freeze }),
      });
    },
  };

  async probeCapabilities(): Promise<HalCapabilitiesSnapshot> {
    const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number; gpu?: any; connection?: { effectiveType?: string } }) : null;
    const win = typeof window !== 'undefined' ? window : null;

    let webGpuAvailable = false;
    let webGpuAdapterName: string | null = null;
    if (nav?.gpu?.requestAdapter) {
      try {
        const adapter = await nav.gpu.requestAdapter();
        if (adapter) {
          webGpuAvailable = true;
          const info = (adapter as any).info || (await (adapter as any).requestAdapterInfo?.().catch(() => null));
          webGpuAdapterName = info?.description || info?.architecture || info?.vendor || 'WebGPU Adapter';
        }
      } catch {
        webGpuAvailable = false;
      }
    }

    const [quota, daemon] = await Promise.all([
      this.storage.estimateQuota(),
      this.native.getDaemonStatus().catch(() => null),
    ]);
    const dims = this.display.getDimensions();
    const haldReady = Boolean(daemon?.available || this.cachedHaldAvailable);

    return {
      target: this.target,
      cpuCores: nav?.hardwareConcurrency || 1,
      deviceMemoryGb: typeof nav?.deviceMemory === 'number' ? nav.deviceMemory : null,
      displayWidth: dims.width,
      displayHeight: dims.height,
      pixelRatio: dims.pixelRatio,
      online: this.network.isOnline(),
      connectionType: this.network.getConnectionType(),
      webGpuAvailable,
      webGpuAdapterName,
      wasmAvailable: typeof WebAssembly !== 'undefined',
      opfsAvailable: Boolean(nav?.storage && typeof nav.storage.getDirectory === 'function'),
      localFsAvailable: Boolean(win && typeof (win as any).showDirectoryPicker === 'function'),
      coiActive: Boolean((globalThis as any).crossOriginIsolated),
      sharedArrayBuffer: typeof SharedArrayBuffer !== 'undefined',
      wakeLockSupported: this.power.isWakeLockSupported(),
      wakeLockActive: this.power.isWakeLockActive(),
      geolocationSupported: this.location.supported,
      storageUsageBytes: quota.usageBytes,
      storageQuotaBytes: quota.quotaBytes,
      controllers: {
        power: this.power.supported || this.target === 'linux-session' || haldReady,
        network: this.network.supported,
        location: this.location.supported,
        audio: this.audio.supported,
        display: this.display.supported,
        storage: this.storage.supported,
        pty: this.pty.supported || haldReady,
        launcher: this.launcher.supported || haldReady,
        auth: this.auth.supported,
      },
    };
  }
}

export const platformHal: PlatformHAL = new BrowserHostHAL();
