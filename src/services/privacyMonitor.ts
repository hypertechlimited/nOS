export type PrivacyModuleId =
  | 'location'
  | 'mic'
  | 'camera'
  | 'screen'
  | 'bluetooth'
  | 'clipboard'
  | 'network'
  | 'agent';

export interface PrivacyModuleMeta {
  id: PrivacyModuleId;
  label: string;
  shortLabel: string;
  description: string;
  dotColor: string;
  glowRgba: string;
  badgeClass: string;
}

export interface PrivacyActiveLease {
  id: string;
  source: string;
  detail?: string;
  startedAt: number;
}

export interface PrivacyModuleStatus {
  id: PrivacyModuleId;
  active: boolean;
  blocked: boolean;
  activeCount: number;
  activeSources: string[];
  lastUsedAt: number | null;
  lastSource: string | null;
  lastDetail: string | null;
}

export interface PrivacyEventEntry {
  id: string;
  ts: number;
  module: PrivacyModuleId;
  source: string;
  action: 'started' | 'stopped' | 'pulse' | 'blocked' | 'policy';
  detail?: string;
}

export interface PrivacySnapshot {
  modules: Record<PrivacyModuleId, PrivacyModuleStatus>;
  activeModules: PrivacyModuleId[];
  blockedModules: PrivacyModuleId[];
  events: PrivacyEventEntry[];
}

export const PRIVACY_MODULES: PrivacyModuleMeta[] = [
  {
    id: 'mic',
    label: 'Microphone',
    shortLabel: 'Mic',
    description: 'Audio capture for voice calls and media input.',
    dotColor: '#f59e0b',
    glowRgba: 'rgba(245, 158, 11, 0.72)',
    badgeClass: 'text-amber-500 dark:text-amber-300 border-amber-500/35 bg-amber-500/12',
  },
  {
    id: 'camera',
    label: 'Camera',
    shortLabel: 'Cam',
    description: 'Video capture for video calls and optical input.',
    dotColor: '#10b981',
    glowRgba: 'rgba(16, 185, 129, 0.72)',
    badgeClass: 'text-emerald-600 dark:text-emerald-300 border-emerald-500/35 bg-emerald-500/12',
  },
  {
    id: 'location',
    label: 'Location',
    shortLabel: 'Loc',
    description: 'Device geolocation used by Weather, Maps, and HAL.',
    dotColor: '#3b82f6',
    glowRgba: 'rgba(59, 130, 246, 0.72)',
    badgeClass: 'text-blue-600 dark:text-sky-300 border-blue-500/35 bg-blue-500/12',
  },
  {
    id: 'screen',
    label: 'Screen Wake Lock',
    shortLabel: 'Wake',
    description: 'Keeps the display awake during builds or presentations.',
    dotColor: '#06b6d4',
    glowRgba: 'rgba(6, 182, 212, 0.72)',
    badgeClass: 'text-cyan-600 dark:text-cyan-300 border-cyan-500/35 bg-cyan-500/12',
  },
  {
    id: 'bluetooth',
    label: 'Bluetooth',
    shortLabel: 'BT',
    description: 'Wireless peripheral discovery and pairing.',
    dotColor: '#6366f1',
    glowRgba: 'rgba(99, 102, 241, 0.72)',
    badgeClass: 'text-indigo-600 dark:text-indigo-300 border-indigo-500/35 bg-indigo-500/12',
  },
  {
    id: 'clipboard',
    label: 'Clipboard',
    shortLabel: 'Clip',
    description: 'Copy and paste history access across desktop apps.',
    dotColor: '#eab308',
    glowRgba: 'rgba(234, 179, 8, 0.68)',
    badgeClass: 'text-yellow-700 dark:text-yellow-300 border-yellow-500/35 bg-yellow-500/12',
  },
  {
    id: 'agent',
    label: 'Agent Control',
    shortLabel: 'Agent',
    description: 'Autonomous or remote agent read/write/control sessions.',
    dotColor: '#a855f7',
    glowRgba: 'rgba(168, 85, 247, 0.75)',
    badgeClass: 'text-purple-600 dark:text-purple-300 border-purple-500/35 bg-purple-500/12',
  },
  {
    id: 'network',
    label: 'Network Proxy',
    shortLabel: 'Net',
    description: 'Outbound requests sent through the nOS network layer.',
    dotColor: '#0ea5e9',
    glowRgba: 'rgba(14, 165, 233, 0.68)',
    badgeClass: 'text-sky-600 dark:text-sky-300 border-sky-500/35 bg-sky-500/12',
  },
];

export const PRIVACY_MODULE_MAP: Record<PrivacyModuleId, PrivacyModuleMeta> = PRIVACY_MODULES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<PrivacyModuleId, PrivacyModuleMeta>
);

const STORAGE_KEY = 'nos:privacy-blocks:v1';
const MAX_EVENTS = 80;
const MODULE_IDS: PrivacyModuleId[] = PRIVACY_MODULES.map((m) => m.id);

function loadBlockedState(): Partial<Record<PrivacyModuleId, boolean>> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (!raw || typeof raw !== 'object') return {};
    const result: Partial<Record<PrivacyModuleId, boolean>> = {};
    for (const id of MODULE_IDS) {
      if (raw[id] === true) result[id] = true;
    }
    return result;
  } catch {
    return {};
  }
}

function saveBlockedState(blocked: Record<PrivacyModuleId, boolean>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(blocked));
  } catch {
    // ignore storage errors
  }
}

class PrivacyMonitorService {
  private leases: Record<PrivacyModuleId, Map<string, PrivacyActiveLease>>;
  private blocked: Record<PrivacyModuleId, boolean>;
  private lastMeta: Record<PrivacyModuleId, { at: number | null; source: string | null; detail: string | null }>;
  private events: PrivacyEventEntry[] = [];
  private listeners = new Set<() => void>();
  private pulseTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private stateLeases = new Map<PrivacyModuleId, () => void>();
  private leaseSeq = 0;
  private snapshot: PrivacySnapshot;

  constructor() {
    const savedBlocked = loadBlockedState();
    this.leases = {} as Record<PrivacyModuleId, Map<string, PrivacyActiveLease>>;
    this.blocked = {} as Record<PrivacyModuleId, boolean>;
    this.lastMeta = {} as Record<PrivacyModuleId, { at: number | null; source: string | null; detail: string | null }>;

    for (const id of MODULE_IDS) {
      this.leases[id] = new Map();
      this.blocked[id] = Boolean(savedBlocked[id]);
      this.lastMeta[id] = { at: null, source: null, detail: null };
    }
    this.snapshot = this.buildSnapshot();
  }

  private buildSnapshot(): PrivacySnapshot {
    const modules = {} as Record<PrivacyModuleId, PrivacyModuleStatus>;
    const activeModules: PrivacyModuleId[] = [];
    const blockedModules: PrivacyModuleId[] = [];

    for (const id of MODULE_IDS) {
      const leaseMap = this.leases[id];
      const activeSources = Array.from(new Set(Array.from(leaseMap.values()).map((l) => l.source)));
      const active = leaseMap.size > 0;
      const blocked = this.blocked[id];
      if (active) activeModules.push(id);
      if (blocked) blockedModules.push(id);
      modules[id] = {
        id,
        active,
        blocked,
        activeCount: leaseMap.size,
        activeSources,
        lastUsedAt: this.lastMeta[id].at,
        lastSource: this.lastMeta[id].source,
        lastDetail: this.lastMeta[id].detail,
      };
    }

    return {
      modules,
      activeModules,
      blockedModules,
      events: this.events,
    };
  }

  private emit(): void {
    this.snapshot = this.buildSnapshot();
    for (const fn of this.listeners) {
      try {
        fn();
      } catch {
        // isolate listener errors
      }
    }
  }

  private pushEvent(entry: Omit<PrivacyEventEntry, 'id' | 'ts'>): void {
    const next: PrivacyEventEntry = {
      ...entry,
      id: `priv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ts: Date.now(),
    };
    this.events = [next, ...this.events].slice(0, MAX_EVENTS);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getSnapshot(): PrivacySnapshot {
    return this.snapshot;
  }

  isBlocked(module: PrivacyModuleId): boolean {
    return Boolean(this.blocked[module]);
  }

  setBlocked(module: PrivacyModuleId, blocked: boolean): void {
    if (this.blocked[module] === blocked) return;
    this.blocked[module] = blocked;
    saveBlockedState(this.blocked);
    if (blocked && this.leases[module].size > 0) {
      this.leases[module].clear();
    }
    this.pushEvent({
      module,
      source: 'Security',
      action: 'policy',
      detail: blocked
        ? `${PRIVACY_MODULE_MAP[module].label} access blocked by user`
        : `${PRIVACY_MODULE_MAP[module].label} access allowed`,
    });
    this.emit();
  }

  recordBlockedAttempt(module: PrivacyModuleId, source: string, detail?: string): void {
    this.lastMeta[module] = { at: Date.now(), source, detail: detail || 'Blocked by privacy policy' };
    this.pushEvent({
      module,
      source,
      action: 'blocked',
      detail: detail || `${PRIVACY_MODULE_MAP[module].label} request blocked by Security settings`,
    });
    this.emit();
  }

  startActivity(module: PrivacyModuleId, source: string, detail?: string): () => void {
    const id = `lease-${++this.leaseSeq}`;
    const now = Date.now();
    this.leases[module].set(id, { id, source, detail, startedAt: now });
    this.lastMeta[module] = { at: now, source, detail: detail || null };
    this.pushEvent({
      module,
      source,
      action: 'started',
      detail,
    });
    this.emit();

    let released = false;
    return () => {
      if (released) return;
      released = true;
      const had = this.leases[module].delete(id);
      if (had) {
        this.pushEvent({
          module,
          source,
          action: 'stopped',
          detail,
        });
        this.emit();
      }
    };
  }

  setStateActivity(module: PrivacyModuleId, active: boolean, source: string, detail?: string): void {
    const existingStop = this.stateLeases.get(module);
    if (!active) {
      if (existingStop) {
        this.stateLeases.delete(module);
        existingStop();
      }
      return;
    }
    if (existingStop) {
      this.lastMeta[module] = { at: this.lastMeta[module].at ?? Date.now(), source, detail: detail || null };
      const lease = Array.from(this.leases[module].values())[0];
      if (lease && (lease.source !== source || lease.detail !== detail)) {
        lease.source = source;
        lease.detail = detail;
        this.emit();
      }
      return;
    }
    const stop = this.startActivity(module, source, detail);
    this.stateLeases.set(module, stop);
  }

  recordPulse(module: PrivacyModuleId, source: string, detail?: string, durationMs = 2400): void {
    const timerKey = `${module}:${source}`;
    const prevTimer = this.pulseTimers.get(timerKey);
    if (prevTimer) clearTimeout(prevTimer);

    const existingId = `pulse-${timerKey}`;
    const now = Date.now();
    this.leases[module].set(existingId, { id: existingId, source, detail, startedAt: now });
    this.lastMeta[module] = { at: now, source, detail: detail || null };
    this.pushEvent({
      module,
      source,
      action: 'pulse',
      detail,
    });
    this.emit();

    const timer = setTimeout(() => {
      this.pulseTimers.delete(timerKey);
      if (this.leases[module].delete(existingId)) {
        this.emit();
      }
    }, Math.max(400, durationMs));
    this.pulseTimers.set(timerKey, timer);
  }

  clearHistory(): void {
    this.events = [];
    this.emit();
  }

  resetForTests(): void {
    for (const timer of this.pulseTimers.values()) clearTimeout(timer);
    this.pulseTimers.clear();
    this.stateLeases.clear();
    this.events = [];
    for (const id of MODULE_IDS) {
      this.leases[id].clear();
      this.blocked[id] = false;
      this.lastMeta[id] = { at: null, source: null, detail: null };
    }
    saveBlockedState(this.blocked);
    this.emit();
  }
}

export const privacyMonitor = new PrivacyMonitorService();
