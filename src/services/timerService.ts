import { nativeKernel } from './kernel';

export interface TimerAlarm {
  id: string;
  time: string; // HH:MM
  label: string;
  enabled: boolean;
  lastTriggeredMinute?: string;
}

export interface TimerServiceState {
  countdownTotalSec: number;
  countdownRemainingSec: number;
  countdownRunning: boolean;
  countdownLabel: string;
  stopwatchElapsedMs: number;
  stopwatchRunning: boolean;
  stopwatchLaps: number[];
  alarms: TimerAlarm[];
}

export type TimerTriggerEvent = {
  kind: 'countdown' | 'alarm';
  label: string;
};

const ALARMS_KEY = 'nos:alarms:v1';

class TimerService {
  private state: TimerServiceState;
  private listeners = new Set<() => void>();
  private triggerListeners = new Set<(ev: TimerTriggerEvent) => void>();
  private tickHandle: number | null = null;
  private lastCountdownTick = 0;
  private stopwatchStartedAt = 0;
  private lastCheckedMinute = '';

  constructor() {
    this.state = {
      countdownTotalSec: 25 * 60,
      countdownRemainingSec: 25 * 60,
      countdownRunning: false,
      countdownLabel: 'Focus Session',
      stopwatchElapsedMs: 0,
      stopwatchRunning: false,
      stopwatchLaps: [],
      alarms: this.loadAlarms(),
    };
    this.ensureAlarmWatcher();
    nativeKernel.registerHooks('timerd', {
      onRestart: () => {
        this.pauseCountdown();
        this.pauseStopwatch();
        this.syncKernel();
      },
    });
  }

  private loadAlarms(): TimerAlarm[] {
    if (typeof localStorage === 'undefined') return [];
    try {
      const raw = JSON.parse(localStorage.getItem(ALARMS_KEY) || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  }

  private saveAlarms(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(ALARMS_KEY, JSON.stringify(this.state.alarms));
    } catch {
      // ignore
    }
  }

  private syncKernel(): void {
    const active: string[] = [];
    if (this.state.countdownRunning) active.push(`Timer ${formatDurationClock(this.state.countdownRemainingSec)}`);
    if (this.state.stopwatchRunning) active.push('Stopwatch running');
    const enabledAlarms = this.state.alarms.filter((a) => a.enabled).length;
    if (enabledAlarms > 0) active.push(`${enabledAlarms} alarm(s)`);
    nativeKernel.updateStatus('timerd', 'running', active.length ? active.join(' · ') : 'Idle');
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  private emitTrigger(ev: TimerTriggerEvent): void {
    for (const fn of this.triggerListeners) fn(ev);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onTrigger(listener: (ev: TimerTriggerEvent) => void): () => void {
    this.triggerListeners.add(listener);
    return () => this.triggerListeners.delete(listener);
  }

  getState(): TimerServiceState {
    return this.state;
  }

  private ensureTicker(): void {
    if (typeof window === 'undefined') return;
    if (this.tickHandle !== null) return;
    this.tickHandle = window.setInterval(() => this.tick(), 250);
  }

  private maybeStopTicker(): void {
    if (!this.state.countdownRunning && !this.state.stopwatchRunning && this.tickHandle !== null) {
      window.clearInterval(this.tickHandle);
      this.tickHandle = null;
    }
  }

  private ensureAlarmWatcher(): void {
    if (typeof window === 'undefined') return;
    window.setInterval(() => {
      if (!this.state.alarms.some((a) => a.enabled)) return;
      const now = new Date();
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const currentKey = `${hh}:${mm}`;
      if (currentKey === this.lastCheckedMinute) return;
      this.lastCheckedMinute = currentKey;

      let changed = false;
      this.state = {
        ...this.state,
        alarms: this.state.alarms.map((a) => {
          if (a.enabled && a.time === currentKey && a.lastTriggeredMinute !== currentKey) {
            changed = true;
            this.emitTrigger({ kind: 'alarm', label: a.label || `Alarm ${a.time}` });
            return { ...a, lastTriggeredMinute: currentKey };
          }
          return a;
        }),
      };
      if (changed) {
        this.saveAlarms();
        this.emit();
      }
    }, 5000);
  }

  private tick(): void {
    const now = Date.now();
    let changed = false;

    if (this.state.countdownRunning) {
      const elapsedSec = Math.floor((now - this.lastCountdownTick) / 1000);
      if (elapsedSec >= 1) {
        this.lastCountdownTick += elapsedSec * 1000;
        const nextRem = Math.max(0, this.state.countdownRemainingSec - elapsedSec);
        changed = true;
        if (nextRem === 0) {
          this.state = { ...this.state, countdownRemainingSec: 0, countdownRunning: false };
          this.emitTrigger({ kind: 'countdown', label: this.state.countdownLabel });
          this.syncKernel();
        } else {
          this.state = { ...this.state, countdownRemainingSec: nextRem };
          this.syncKernel();
        }
      }
    }

    if (this.state.stopwatchRunning) {
      const elapsed = now - this.stopwatchStartedAt;
      if (elapsed !== this.state.stopwatchElapsedMs) {
        this.state = { ...this.state, stopwatchElapsedMs: elapsed };
        changed = true;
      }
    }

    if (changed) this.emit();
    this.maybeStopTicker();
  }

  setCountdownPreset(minutes: number, label = 'Focus Timer'): void {
    const total = Math.max(5, Math.min(180 * 60, Math.round(minutes * 60)));
    this.state = {
      ...this.state,
      countdownTotalSec: total,
      countdownRemainingSec: total,
      countdownRunning: false,
      countdownLabel: label,
    };
    this.syncKernel();
    this.emit();
  }

  startCountdown(): void {
    if (this.state.countdownRemainingSec <= 0) {
      this.state = { ...this.state, countdownRemainingSec: this.state.countdownTotalSec };
    }
    this.lastCountdownTick = Date.now();
    this.state = { ...this.state, countdownRunning: true };
    this.ensureTicker();
    this.syncKernel();
    this.emit();
  }

  pauseCountdown(): void {
    this.state = { ...this.state, countdownRunning: false };
    this.maybeStopTicker();
    this.syncKernel();
    this.emit();
  }

  resetCountdown(): void {
    this.state = {
      ...this.state,
      countdownRunning: false,
      countdownRemainingSec: this.state.countdownTotalSec,
    };
    this.maybeStopTicker();
    this.syncKernel();
    this.emit();
  }

  startStopwatch(): void {
    this.stopwatchStartedAt = Date.now() - this.state.stopwatchElapsedMs;
    this.state = { ...this.state, stopwatchRunning: true };
    this.ensureTicker();
    this.syncKernel();
    this.emit();
  }

  pauseStopwatch(): void {
    this.state = { ...this.state, stopwatchRunning: false };
    this.maybeStopTicker();
    this.syncKernel();
    this.emit();
  }

  lapStopwatch(): void {
    this.state = {
      ...this.state,
      stopwatchLaps: [this.state.stopwatchElapsedMs, ...this.state.stopwatchLaps].slice(0, 20),
    };
    this.emit();
  }

  resetStopwatch(): void {
    this.state = {
      ...this.state,
      stopwatchRunning: false,
      stopwatchElapsedMs: 0,
      stopwatchLaps: [],
    };
    this.maybeStopTicker();
    this.syncKernel();
    this.emit();
  }

  addAlarm(time: string, label: string): void {
    if (!/^\d{2}:\d{2}$/.test(time)) return;
    const item: TimerAlarm = {
      id: `alm-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      time,
      label: label.trim().slice(0, 40) || 'Alarm',
      enabled: true,
    };
    this.state = { ...this.state, alarms: [...this.state.alarms, item] };
    this.saveAlarms();
    this.syncKernel();
    this.emit();
  }

  toggleAlarm(id: string): void {
    this.state = {
      ...this.state,
      alarms: this.state.alarms.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a)),
    };
    this.saveAlarms();
    this.syncKernel();
    this.emit();
  }

  removeAlarm(id: string): void {
    this.state = {
      ...this.state,
      alarms: this.state.alarms.filter((a) => a.id !== id),
    };
    this.saveAlarms();
    this.syncKernel();
    this.emit();
  }
}

export function formatDurationClock(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const timerService = new TimerService();
