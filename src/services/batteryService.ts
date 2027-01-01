import { nativeKernel } from './kernel';
import { eventBus } from './eventBus';

interface BatteryManagerLike extends EventTarget {
  charging: boolean;
  chargingTime: number;
  dischargingTime: number;
  level: number;
}

export interface BatteryHistorySample {
  ts: number;
  levelPercent: number;
  charging: boolean;
}

export interface BatterySnapshot {
  supported: boolean;
  charging: boolean;
  levelPercent: number | null;
  chargingTime: number;
  dischargingTime: number;
  history: BatteryHistorySample[];
  autoEcoTriggered: boolean;
}

const MAX_HISTORY_SAMPLES = 24;

export function formatBatteryDuration(seconds: number): string | null {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.round((seconds % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins}m`;
}

class BatteryTelemetryService {
  private snapshot: BatterySnapshot = {
    supported: false,
    charging: false,
    levelPercent: null,
    chargingTime: Infinity,
    dischargingTime: Infinity,
    history: [],
    autoEcoTriggered: false,
  };
  private listeners = new Set<() => void>();
  private initialized = false;
  private autoEcoEnabled = true;
  private autoEcoThreshold = 20;
  private autoRestoreOnAC = true;
  private autoHibernateIdle = true;
  private preAutoEcoProfile: 'eco' | 'balanced' | 'performance' = 'balanced';
  private manager: BatteryManagerLike | null = null;
  private cleanupFn: (() => void) | null = null;

  configureAutoEco(
    enabled: boolean,
    thresholdPercent: number,
    opts?: { autoRestoreOnAC?: boolean; autoHibernateIdle?: boolean }
  ): void {
    this.autoEcoEnabled = enabled;
    this.autoEcoThreshold = Math.max(5, Math.min(50, Math.round(thresholdPercent)));
    if (opts?.autoRestoreOnAC !== undefined) this.autoRestoreOnAC = opts.autoRestoreOnAC;
    if (opts?.autoHibernateIdle !== undefined) this.autoHibernateIdle = opts.autoHibernateIdle;
    this.evaluateAutoEco();
  }

  getSnapshot(): BatterySnapshot {
    return this.snapshot;
  }

  subscribe(listener: () => void): () => void {
    this.ensureInit();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const fn of this.listeners) {
      try {
        fn();
      } catch {
        // isolate subscriber errors
      }
    }
  }

  private evaluateAutoEco(): void {
    const { supported, levelPercent, charging, autoEcoTriggered } = this.snapshot;
    if (!supported || levelPercent === null || !this.autoEcoEnabled) return;

    if (!charging && levelPercent <= this.autoEcoThreshold && !autoEcoTriggered) {
      const current = nativeKernel.getPowerProfile();
      this.preAutoEcoProfile = current === 'eco' ? 'balanced' : current;
      this.snapshot = { ...this.snapshot, autoEcoTriggered: true };
      if (current !== 'eco') {
        nativeKernel.setPowerProfile('eco');
        eventBus.emit({
          source: 'kernel',
          level: 'warn',
          action: 'power.auto_eco',
          summary: `Battery at ${levelPercent}% — switched automatically to Eco mode`,
        });
      }
      if (this.autoHibernateIdle) {
        nativeKernel.hibernateIdleProcesses();
      }
      this.emit();
    } else if ((charging || levelPercent > this.autoEcoThreshold + 5) && autoEcoTriggered) {
      this.snapshot = { ...this.snapshot, autoEcoTriggered: false };
      if (this.autoRestoreOnAC && nativeKernel.getPowerProfile() === 'eco') {
        const restore = this.preAutoEcoProfile === 'eco' ? 'balanced' : this.preAutoEcoProfile;
        nativeKernel.setPowerProfile(restore);
        eventBus.emit({
          source: 'kernel',
          level: 'info',
          action: 'power.auto_restore',
          summary: charging
            ? `Charging detected — restored ${restore} power profile`
            : `Battery recovered to ${levelPercent}% — restored ${restore} power profile`,
        });
      }
      this.emit();
    }
  }

  private recordSample(levelPercent: number, charging: boolean): void {
    const now = Date.now();
    const last = this.snapshot.history[this.snapshot.history.length - 1];
    const shouldAppend =
      !last || last.levelPercent !== levelPercent || last.charging !== charging || now - last.ts >= 60_000;
    const history = shouldAppend
      ? [...this.snapshot.history, { ts: now, levelPercent, charging }].slice(-MAX_HISTORY_SAMPLES)
      : this.snapshot.history;
    this.snapshot = {
      ...this.snapshot,
      history,
    };
  }

  private mounted = true;

  private ensureInit(): void {
    if (this.initialized || typeof navigator === 'undefined') return;
    this.initialized = true;

    const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManagerLike> };
    if (typeof nav.getBattery !== 'function') return;

    const sync = () => {
      if (!this.mounted || !this.manager) return;
      const levelPercent = Math.round(Math.max(0, Math.min(1, this.manager.level)) * 100);
      const charging = Boolean(this.manager.charging);
      this.snapshot = {
        ...this.snapshot,
        supported: true,
        charging,
        levelPercent,
        chargingTime: this.manager.chargingTime,
        dischargingTime: this.manager.dischargingTime,
      };
      this.recordSample(levelPercent, charging);
      this.evaluateAutoEco();
      this.emit();
    };

    nav
      .getBattery()
      .then((bat) => {
        if (!this.mounted) return;
        this.manager = bat;
        sync();
        bat.addEventListener('levelchange', sync);
        bat.addEventListener('chargingchange', sync);
        bat.addEventListener('chargingtimechange', sync);
        bat.addEventListener('dischargingtimechange', sync);
        this.cleanupFn = () => {
          bat.removeEventListener('levelchange', sync);
          bat.removeEventListener('chargingchange', sync);
          bat.removeEventListener('chargingtimechange', sync);
          bat.removeEventListener('dischargingtimechange', sync);
        };
      })
      .catch(() => {
        // Browser policy blocked Battery API inside this origin/frame
      });
  }

  dispose(): void {
    this.mounted = false;
    this.cleanupFn?.();
    this.cleanupFn = null;
  }
}

export const batteryService = new BatteryTelemetryService();
