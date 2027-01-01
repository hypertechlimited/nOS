import type { HalCapabilitiesSnapshot, HalTarget } from '../types/os';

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

export interface PlatformHAL {
  readonly target: HalTarget;
  probeCapabilities: () => Promise<HalCapabilitiesSnapshot>;
  subscribe: (fn: () => void) => () => void;
  power: HalPowerController;
  network: HalNetworkController;
  audio: HalAudioController;
  display: HalDisplayController;
  storage: HalStorageController;
  pty: HalPtyController;
  launcher: HalLauncherController;
  auth: HalAuthController;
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
          this.emit();
        }
        return false;
      }
      if (this.wakeLockSentinel && !this.wakeLockSentinel.released) return true;
      const sentinel = await navigator.wakeLock.request('screen');
      this.wakeLockSentinel = sentinel;
      sentinel.addEventListener('release', () => {
        if (this.wakeLockSentinel === sentinel) {
          this.wakeLockSentinel = null;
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
    isOnline: () => (typeof navigator !== 'undefined' ? navigator.onLine : true),
    getConnectionType: () => {
      const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { connection?: { effectiveType?: string } }) : null;
      return nav?.connection?.effectiveType || null;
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
      return Boolean(res?.ok);
    },
  };

  auth: HalAuthController = {
    supported: true,
    get supportsBiometric() {
      return detectHalTarget() === 'linux-session';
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

    const quota = await this.storage.estimateQuota();
    const dims = this.display.getDimensions();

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
      storageUsageBytes: quota.usageBytes,
      storageQuotaBytes: quota.quotaBytes,
      controllers: {
        power: this.power.supported || this.target === 'linux-session',
        network: this.network.supported,
        audio: this.audio.supported,
        display: this.display.supported,
        storage: this.storage.supported,
        pty: this.pty.supported,
        launcher: this.launcher.supported,
        auth: this.auth.supported,
      },
    };
  }
}

export const platformHal: PlatformHAL = new BrowserHostHAL();
