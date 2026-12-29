import type { KernelEventEntry, KernelEventLevel, KernelEventSource } from '../types/os.ts';

const MAX_EVENTS = 500;

export interface KernelEventFilter {
  source?: KernelEventSource | 'all';
  level?: KernelEventLevel | 'all';
  query?: string;
}

export function filterKernelEvents(
  events: KernelEventEntry[],
  filter: KernelEventFilter
): KernelEventEntry[] {
  const source = filter.source && filter.source !== 'all' ? filter.source : null;
  const level = filter.level && filter.level !== 'all' ? filter.level : null;
  const q = (filter.query || '').trim().toLowerCase();

  return events.filter((e) => {
    if (source && e.source !== source) return false;
    if (level && e.level !== level) return false;
    if (q) {
      const hay = `${e.action} ${e.summary} ${e.source} ${e.meta ? JSON.stringify(e.meta) : ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function eventsToJsonl(events: KernelEventEntry[]): string {
  return events.map((e) => JSON.stringify(e)).join('\n');
}

let seq = 0;

function makeEventId(): string {
  seq += 1;
  return `evt-${Date.now().toString(36)}-${seq.toString(36)}`;
}

class ClientEventBus {
  private buffer: KernelEventEntry[] = [];
  private listeners = new Set<() => void>();

  emit(input: {
    source: KernelEventSource;
    level?: KernelEventLevel;
    action: string;
    summary: string;
    meta?: Record<string, unknown>;
    ts?: number;
  }): KernelEventEntry {
    const entry: KernelEventEntry = {
      id: makeEventId(),
      ts: typeof input.ts === 'number' ? input.ts : Date.now(),
      source: input.source,
      level: input.level || 'info',
      action: input.action,
      summary: input.summary,
      meta: input.meta,
    };
    this.buffer.push(entry);
    if (this.buffer.length > MAX_EVENTS) {
      this.buffer.splice(0, this.buffer.length - MAX_EVENTS);
    }
    for (const fn of this.listeners) {
      try {
        fn();
      } catch {
        // Never break caller on subscriber error
      }
    }
    return entry;
  }

  getEvents(): KernelEventEntry[] {
    return this.buffer.slice();
  }

  clear(): void {
    this.buffer = [];
    for (const fn of this.listeners) fn();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export const eventBus = new ClientEventBus();
