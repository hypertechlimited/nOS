import type { HalCapabilitiesSnapshot } from '../types/os';

export interface HalPowerController {
  isWakeLockSupported: () => boolean;
  isWakeLockActive: () => boolean;
  setWakeLock: (enabled: boolean) => Promise<boolean>;
}

export interface PlatformHAL {
  readonly target: 'browser-host' | 'bios-target';
  probeCapabilities: () => Promise<HalCapabilitiesSnapshot>;
  power: HalPowerController;
}

class BrowserHostHAL implements PlatformHAL {
  readonly target = 'browser-host' as const;
  private wakeLockSentinel: WakeLockSentinel | null = null;
  private listeners = new Set<() => void>();

  constructor() {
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

  power: HalPowerController = {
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

    let storageUsageBytes: number | null = null;
    let storageQuotaBytes: number | null = null;
    if (nav?.storage?.estimate) {
      try {
        const est = await nav.storage.estimate();
        storageUsageBytes = typeof est.usage === 'number' ? est.usage : null;
        storageQuotaBytes = typeof est.quota === 'number' ? est.quota : null;
      } catch {
        // ignore quota errors
      }
    }

    return {
      target: this.target,
      cpuCores: nav?.hardwareConcurrency || 1,
      deviceMemoryGb: typeof nav?.deviceMemory === 'number' ? nav.deviceMemory : null,
      displayWidth: win?.innerWidth || 0,
      displayHeight: win?.innerHeight || 0,
      pixelRatio: win?.devicePixelRatio || 1,
      online: nav?.onLine ?? true,
      connectionType: nav?.connection?.effectiveType || null,
      webGpuAvailable,
      webGpuAdapterName,
      wasmAvailable: typeof WebAssembly !== 'undefined',
      opfsAvailable: Boolean(nav?.storage && typeof nav.storage.getDirectory === 'function'),
      localFsAvailable: Boolean(win && typeof (win as any).showDirectoryPicker === 'function'),
      coiActive: Boolean((globalThis as any).crossOriginIsolated),
      sharedArrayBuffer: typeof SharedArrayBuffer !== 'undefined',
      wakeLockSupported: this.power.isWakeLockSupported(),
      wakeLockActive: this.power.isWakeLockActive(),
      storageUsageBytes,
      storageQuotaBytes,
    };
  }
}

export const platformHal = new BrowserHostHAL();
