import { APP_MAP } from '../lib/apps';
import type { AppId, ContinuityTarget, ShellProfile, WindowLaunchArgs } from '../types/os';
import { eventBus } from './eventBus';

export interface ContinuityHandoffPacket {
  id: string;
  senderTabId: string;
  appId: AppId;
  title: string;
  args?: WindowLaunchArgs;
  target: ContinuityTarget;
  sourceProfile: ShellProfile;
  createdAt: number;
}

export const CONTINUITY_TARGET_LABELS: Record<ContinuityTarget, string> = {
  desktop: 'Workstation',
  tablet: 'Tablet Pad',
  mobile: 'Phone Link',
};

const STORAGE_KEY = 'nos:continuity-handoff:v1';
const HISTORY_KEY = 'nos:continuity-history:v1';
const CHANNEL_NAME = 'nos-super-device';

const TAB_ID = `tab-${Math.random().toString(36).slice(2, 8)}`;

export function createHandoffPacket(input: {
  appId: AppId;
  title: string;
  args?: WindowLaunchArgs;
  target: ContinuityTarget;
  sourceProfile?: ShellProfile;
  senderTabId?: string;
}): ContinuityHandoffPacket {
  return {
    id: `handoff-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    senderTabId: input.senderTabId || TAB_ID,
    appId: input.appId,
    title: String(input.title || input.appId).slice(0, 80),
    args: input.args && typeof input.args === 'object' ? input.args : undefined,
    target: input.target,
    sourceProfile: input.sourceProfile || 'hybrid',
    createdAt: Date.now(),
  };
}

export function parseHandoffPacket(raw: unknown): ContinuityHandoffPacket | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || typeof obj.appId !== 'string') return null;
  if (!(obj.appId in APP_MAP)) return null;
  const target: ContinuityTarget =
    obj.target === 'tablet' || obj.target === 'mobile' ? obj.target : 'desktop';
  const sourceProfile: ShellProfile =
    obj.sourceProfile === 'macos' ||
    obj.sourceProfile === 'ipados' ||
    obj.sourceProfile === 'windows' ||
    obj.sourceProfile === 'harmony' ||
    obj.sourceProfile === 'linux'
      ? obj.sourceProfile
      : 'hybrid';

  return {
    id: obj.id,
    senderTabId: typeof obj.senderTabId === 'string' ? obj.senderTabId : 'remote',
    appId: obj.appId as AppId,
    title: typeof obj.title === 'string' && obj.title.trim() ? obj.title.slice(0, 80) : obj.appId,
    args: obj.args && typeof obj.args === 'object' ? (obj.args as WindowLaunchArgs) : undefined,
    target,
    sourceProfile,
    createdAt: typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt) ? obj.createdAt : Date.now(),
  };
}

class ContinuityService {
  private incoming: ContinuityHandoffPacket | null = null;
  private history: ContinuityHandoffPacket[] = [];
  private listeners = new Set<() => void>();
  private channel: BroadcastChannel | null = null;

  constructor() {
    this.history = this.loadHistory();
    this.incoming = this.loadIncoming();

    if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
      try {
        this.channel = new BroadcastChannel(CHANNEL_NAME);
        (this.channel as unknown as { unref?: () => void }).unref?.();
        this.channel.onmessage = (event) => {
          const parsed = parseHandoffPacket(event.data);
          if (!parsed || parsed.senderTabId === TAB_ID) return;
          this.acceptRemotePacket(parsed);
        };
      } catch {
        this.channel = null;
      }
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (e) => {
        if (e.key !== STORAGE_KEY || !e.newValue) return;
        try {
          const parsed = parseHandoffPacket(JSON.parse(e.newValue));
          if (parsed && parsed.senderTabId !== TAB_ID) {
            this.acceptRemotePacket(parsed);
          }
        } catch {
          // ignore malformed cross-tab packet
        }
      });
    }
  }

  private loadIncoming(): ContinuityHandoffPacket | null {
    if (typeof localStorage === 'undefined') return null;
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      const parsed = parseHandoffPacket(raw);
      if (!parsed) return null;
      // Only surface recent packets (< 30 min old)
      if (Date.now() - parsed.createdAt > 30 * 60_000) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  private loadHistory(): ContinuityHandoffPacket[] {
    if (typeof localStorage === 'undefined') return [];
    try {
      const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      return raw.map(parseHandoffPacket).filter((x): x is ContinuityHandoffPacket => Boolean(x)).slice(0, 8);
    } catch {
      return [];
    }
  }

  private saveHistory(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(this.history.slice(0, 8)));
    } catch {
      // ignore quota
    }
  }

  private acceptRemotePacket(packet: ContinuityHandoffPacket): void {
    this.incoming = packet;
    this.history = [packet, ...this.history.filter((h) => h.id !== packet.id)].slice(0, 8);
    this.saveHistory();
    this.emit();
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

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  sendHandoff(input: {
    appId: AppId;
    title: string;
    args?: WindowLaunchArgs;
    target: ContinuityTarget;
    sourceProfile?: ShellProfile;
  }): ContinuityHandoffPacket {
    const packet = createHandoffPacket(input);
    this.incoming = packet;
    this.history = [packet, ...this.history.filter((h) => h.id !== packet.id)].slice(0, 8);
    this.saveHistory();

    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(packet));
      } catch {
        // ignore quota
      }
    }
    try {
      this.channel?.postMessage(packet);
    } catch {
      // ignore closed channel
    }

    eventBus.emit({
      source: 'kernel',
      level: 'info',
      action: 'continuity.handoff.send',
      summary: `Super Device handoff "${packet.title}" -> ${CONTINUITY_TARGET_LABELS[packet.target]}`,
    });
    this.emit();
    return packet;
  }

  getIncomingHandoff(): ContinuityHandoffPacket | null {
    return this.incoming;
  }

  getHistory(): ContinuityHandoffPacket[] {
    return this.history;
  }

  dismissIncoming(): void {
    this.incoming = null;
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // ignore
      }
    }
    this.emit();
  }
}

export const continuityService = new ContinuityService();
